import os
import tempfile
import uuid
from urllib.parse import quote

from flask import current_app

try:
    import oss2
except ImportError:  # local development may not install oss2
    oss2 = None


class AttachmentStorageError(Exception):
    pass


def _normalise_endpoint(value):
    endpoint = (value or '').strip()
    if endpoint and not endpoint.startswith(('http://', 'https://')):
        endpoint = f'https://{endpoint}'
    return endpoint


def _oss_bucket(internal=True):
    bucket_name = (current_app.config.get('OSS_BUCKET') or '').strip()
    if not bucket_name:
        return None
    if oss2 is None:
        raise AttachmentStorageError('已配置 OSS_BUCKET，但服务器未安装 oss2')

    access_key_id = (current_app.config.get('OSS_ACCESS_KEY_ID') or '').strip()
    access_key_secret = (current_app.config.get('OSS_ACCESS_KEY_SECRET') or '').strip()
    if not access_key_id or not access_key_secret:
        raise AttachmentStorageError('OSS_ACCESS_KEY_ID / OSS_ACCESS_KEY_SECRET 未配置')

    if internal:
        endpoint = _normalise_endpoint(
            current_app.config.get('OSS_INTERNAL_ENDPOINT')
            or current_app.config.get('OSS_ENDPOINT')
        )
    else:
        endpoint = _normalise_endpoint(current_app.config.get('OSS_ENDPOINT'))
    if not endpoint:
        raise AttachmentStorageError('OSS Endpoint 未配置')

    auth = oss2.Auth(access_key_id, access_key_secret)
    return oss2.Bucket(auth, endpoint, bucket_name)


def _extension(original_name):
    if '.' not in str(original_name or ''):
        raise ValueError('文件缺少扩展名')
    return str(original_name).rsplit('.', 1)[1].lower()


# 附件类型一律由扩展名推断，不采信客户端上传时声明的 Content-Type。
# 客户端可以把 evil.png 声明成 text/html，一旦原样回写，同源下就会变成可渲染的 HTML。
EXTENSION_MIME_TYPES = {
    'pdf': 'application/pdf',
    'doc': 'application/msword',
    'docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'ppt': 'application/vnd.ms-powerpoint',
    'pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    'xls': 'application/vnd.ms-excel',
    'xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'txt': 'text/plain; charset=utf-8',
    'md': 'text/plain; charset=utf-8',
    'png': 'image/png',
    'jpg': 'image/jpeg',
    'jpeg': 'image/jpeg',
    'gif': 'image/gif',
    'webp': 'image/webp',
    'zip': 'application/zip',
}

DEFAULT_MIME_TYPE = 'application/octet-stream'

# 只允许这几类在浏览器里直接渲染，其余一律 attachment 下载。
INLINE_MIME_TYPES = {
    'application/pdf',
    'image/png',
    'image/jpeg',
    'image/gif',
    'image/webp',
    'text/plain',
}


def mime_type_for(original_name):
    return EXTENSION_MIME_TYPES.get(_extension(original_name), DEFAULT_MIME_TYPE)


def is_inline_safe(mime_type):
    base = str(mime_type or '').split(';', 1)[0].strip().lower()
    return base in INLINE_MIME_TYPES


def _object_key(extension):
    prefix = (current_app.config.get('OSS_PREFIX') or 'hub/').strip()
    if prefix and not prefix.endswith('/'):
        prefix += '/'
    return f'{prefix}{uuid.uuid4().hex}.{extension}'


def store_upload(file_storage, original_name, max_bytes):
    extension = _extension(original_name)
    object_key = _object_key(extension)
    bucket = _oss_bucket()

    upload_dir = None
    if bucket is None:
        upload_dir = current_app.config['HUB_UPLOAD_FOLDER']
        os.makedirs(upload_dir, exist_ok=True)

    fd, temp_path = tempfile.mkstemp(
        prefix='.ecic-upload-',
        suffix=f'.{extension}',
        dir=upload_dir,
    )
    os.close(fd)
    try:
        file_storage.save(temp_path)
        size = os.path.getsize(temp_path)
        if size <= 0:
            raise ValueError('文件为空')
        if size > max_bytes:
            raise ValueError('文件超过大小限制')

        if bucket is not None:
            headers = {'Content-Type': mime_type_for(original_name)}
            bucket.put_object_from_file(object_key, temp_path, headers=headers)
            return f'oss:{object_key}', size

        local_name = f'{uuid.uuid4().hex}.{extension}'
        local_path = os.path.join(upload_dir, local_name)
        os.replace(temp_path, local_path)
        return f'local:{local_name}', size
    finally:
        try:
            if os.path.exists(temp_path):
                os.remove(temp_path)
        except OSError:
            pass


def _object_from_stored_name(stored_name):
    value = str(stored_name or '')
    if value.startswith('oss:'):
        return 'oss', value[4:]
    if value.startswith('local:'):
        return 'local', value[6:]
    return 'local', value


def signed_download_url(stored_name, original_name='', inline=False):
    backend, key = _object_from_stored_name(stored_name)
    if backend != 'oss':
        return None

    bucket = _oss_bucket(internal=False)
    if bucket is None:
        return None

    filename = quote(os.path.basename(str(original_name or '')), safe='')
    mode = 'inline' if inline else 'attachment'
    disposition = f"{mode}; filename*=UTF-8''{filename}" if filename else mode
    params = {'response-content-disposition': disposition}
    ttl = int(current_app.config.get('OSS_SIGNED_URL_TTL', 300) or 300)
    return bucket.sign_url('GET', key, ttl, params=params)


def delete_stored_object(stored_name):
    backend, key = _object_from_stored_name(stored_name)
    if backend == 'oss':
        try:
            bucket = _oss_bucket()
            if bucket is not None:
                bucket.delete_object(key)
        except Exception:
            current_app.logger.exception('Failed to delete OSS object %s', key)
        return

    path = os.path.join(current_app.config['HUB_UPLOAD_FOLDER'], os.path.basename(key))
    try:
        if os.path.exists(path):
            os.remove(path)
    except OSError:
        current_app.logger.warning('Failed to remove local attachment %s', path)


def purge_local_uploads():
    folder = current_app.config['HUB_UPLOAD_FOLDER']
    if not os.path.isdir(folder):
        return 0
    removed = 0
    for entry in os.scandir(folder):
        if not entry.is_file():
            continue
        try:
            os.remove(entry.path)
            removed += 1
        except OSError:
            current_app.logger.warning('Failed to remove local upload %s', entry.path)
    return removed


def purge_oss_prefix():
    bucket = _oss_bucket()
    if bucket is None or oss2 is None:
        return 0
    prefix = (current_app.config.get('OSS_PREFIX') or 'hub/').strip()
    if prefix and not prefix.endswith('/'):
        prefix += '/'
    removed = 0
    for obj in oss2.ObjectIterator(bucket, prefix=prefix):
        bucket.delete_object(obj.key)
        removed += 1
    return removed
