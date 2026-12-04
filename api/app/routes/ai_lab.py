import json
import os
import time
from datetime import date
from pathlib import Path
from urllib.parse import urlparse

import requests
from flask import Blueprint, current_app, jsonify, request
from flask_jwt_extended import get_jwt_identity, jwt_required

from app import db
from app.models.ai_usage import AIUsageDaily


bp = Blueprint('ai_lab', __name__, url_prefix='/api/ai')

DEFAULT_BASE_URL = os.environ.get('AI_BASE_URL') or 'https://api.deepseek.com'
DEFAULT_MODEL = os.environ.get('AI_MODEL') or 'deepseek-flash'
MAX_MESSAGES = 40
MAX_TOTAL_CHARS = 60000


def _number(data, key, default, minimum, maximum):
    try:
        value = float(data.get(key, default))
    except (TypeError, ValueError):
        value = default
    return min(maximum, max(minimum, value))


def _integer(data, key, default, minimum, maximum):
    try:
        value = int(data.get(key, default))
    except (TypeError, ValueError):
        value = default
    return min(maximum, max(minimum, value))


def _normalise_messages(data, system_prompt):
    raw_messages = data.get('messages')
    messages = []

    if isinstance(raw_messages, list):
        for entry in raw_messages[:MAX_MESSAGES]:
            if not isinstance(entry, dict):
                continue
            role = str(entry.get('role', '')).strip()
            content = entry.get('content')
            if role not in {'system', 'user', 'assistant'} or not isinstance(content, str):
                continue
            if content.strip():
                messages.append({'role': role, 'content': content.strip()})
    else:
        prompt = str(data.get('prompt') or '').strip()
        if prompt:
            messages.append({'role': 'user', 'content': prompt})

    if system_prompt:
        messages = [{'role': 'system', 'content': system_prompt}] + [
            message for message in messages if message['role'] != 'system'
        ]

    total_chars = sum(len(message['content']) for message in messages)
    if total_chars > MAX_TOTAL_CHARS:
        raise ValueError('提示词和对话内容过长，请精简后再试。')
    return messages


def _endpoint_for(base_url):
    base = (base_url or DEFAULT_BASE_URL).strip().rstrip('/')
    parsed = urlparse(base)
    if parsed.scheme not in {'http', 'https'} or not parsed.netloc:
        raise ValueError('Base URL 必须是有效的 http 或 https 地址。')
    if parsed.path.endswith('/chat/completions'):
        return base
    return f'{base}/chat/completions'


def _provider_error(response):
    try:
        payload = response.json()
    except ValueError:
        return response.text[:1000] or f'上游接口返回 HTTP {response.status_code}'

    error = payload.get('error') if isinstance(payload, dict) else None
    if isinstance(error, dict):
        return error.get('message') or error.get('code') or str(error)
    if isinstance(error, str):
        return error
    return payload.get('message') if isinstance(payload, dict) else str(payload)[:1000]


def _message_text(message):
    content = message.get('content') if isinstance(message, dict) else None
    if isinstance(content, str):
        return content
    if isinstance(content, list):
        parts = []
        for item in content:
            if isinstance(item, dict) and isinstance(item.get('text'), str):
                parts.append(item['text'])
        return ''.join(parts)
    return ''


def _provider_config():
    config = {
        'base_url': DEFAULT_BASE_URL,
        'model': DEFAULT_MODEL,
        'api_key': '',
    }
    candidates = [
        Path(current_app.instance_path) / 'ai_provider.json',
        Path(__file__).resolve().parents[2] / 'instance' / 'ai_provider.json',
    ]
    for path in candidates:
        try:
            with open(path, 'r', encoding='utf-8') as handle:
                stored = json.load(handle)
            if isinstance(stored, dict):
                config.update({key: stored.get(key) or config[key] for key in config})
            break
        except (OSError, ValueError):
            continue

    config['base_url'] = os.environ.get('AI_BASE_URL') or config['base_url']
    config['model'] = os.environ.get('AI_MODEL') or config['model']
    config['api_key'] = (
        os.environ.get('AI_API_KEY')
        or os.environ.get('DEEPSEEK_API_KEY')
        or os.environ.get('OPENAI_API_KEY')
        or config['api_key']
        or ''
    ).strip()
    return config


def _enforce_daily_limit():
    limit = int(current_app.config.get('AI_DAILY_LIMIT', 0) or 0)
    if limit <= 0:
        return None

    try:
        user_id = int(get_jwt_identity())
    except (TypeError, ValueError):
        return jsonify({'error': '登录状态无效。'}), 401

    today = date.today()
    usage = AIUsageDaily.query.filter_by(
        user_id=user_id, day=today,
    ).with_for_update().first()
    if usage is None:
        usage = AIUsageDaily(user_id=user_id, day=today, request_count=0)
        db.session.add(usage)
        try:
            db.session.flush()
        except Exception:
            db.session.rollback()
            usage = AIUsageDaily.query.filter_by(
                user_id=user_id, day=today,
            ).with_for_update().first()
            if usage is None:
                return jsonify({'error': 'AI 用量记录失败，请稍后再试。'}), 500

    if usage.request_count >= limit:
        db.session.rollback()
        return jsonify({
            'error': f'今日 AI 次数已用完（上限 {limit} 次），明天再来。',
        }), 429

    usage.request_count += 1
    db.session.commit()
    return None


@bp.route('/config', methods=['GET'])
def config():
    provider = _provider_config()
    return jsonify({
        'base_url': provider['base_url'],
        'model': provider['model'],
        'has_server_key': bool(provider['api_key']),
        'daily_limit': int(current_app.config.get('AI_DAILY_LIMIT', 0) or 0),
    }), 200


@bp.route('/chat', methods=['POST'])
@jwt_required()
def chat():
    limited = _enforce_daily_limit()
    if limited is not None:
        return limited

    data = request.get_json(silent=True) or {}
    system_prompt = str(data.get('system_prompt') or '').strip()[:12000]
    provider = _provider_config()

    try:
        messages = _normalise_messages(data, system_prompt)
        endpoint = _endpoint_for(data.get('base_url') or provider['base_url'])
    except ValueError as error:
        return jsonify({'error': str(error)}), 400

    if not messages:
        return jsonify({'error': '请先写下要发送给 AI 的内容。'}), 400

    host = (urlparse(endpoint).hostname or '').lower()
    is_local = host in {'localhost', '127.0.0.1', '::1'}
    allowed_hosts = {
        value.lower()
        for value in (current_app.config.get('AI_ALLOWED_HOSTS') or [])
        if value
    }
    if host not in allowed_hosts and not is_local:
        return jsonify({'error': '该 AI 接口地址未被服务器允许。'}), 400

    model = str(data.get('model') or provider['model']).strip()[:200]
    key_mode = 'personal' if data.get('key_mode') == 'personal' else 'platform'
    if key_mode == 'personal':
        api_key = str(data.get('api_key') or '').strip()
        if not api_key:
            return jsonify({'error': '已选择使用自己的 Key，请填写 API Key。'}), 400
    else:
        api_key = str(provider['api_key'] or '').strip()
    if not api_key and not is_local:
        return jsonify({'error': '平台 Key 尚未配置，请切换为自己的 Key 或在服务端配置 AI_API_KEY。'}), 400

    params = {
        'model': model,
        'messages': messages,
        'temperature': _number(data, 'temperature', 0.7, 0, 2),
        'top_p': _number(data, 'top_p', 1, 0.01, 1),
        'max_tokens': _integer(data, 'max_tokens', 1024, 1, 8192),
        'presence_penalty': _number(data, 'presence_penalty', 0, -2, 2),
        'frequency_penalty': _number(data, 'frequency_penalty', 0, -2, 2),
    }

    seed = data.get('seed')
    if seed not in (None, ''):
        try:
            params['seed'] = int(seed)
        except (TypeError, ValueError):
            return jsonify({'error': 'seed 必须是整数。'}), 400

    stop = data.get('stop')
    if isinstance(stop, str):
        stop = [item.strip() for item in stop.split('\n') if item.strip()]
    if isinstance(stop, list):
        stop = [str(item)[:200] for item in stop[:4] if str(item).strip()]
        if stop:
            params['stop'] = stop

    response_format = data.get('response_format')
    if response_format == 'json_object':
        params['response_format'] = {'type': 'json_object'}

    headers = {'Content-Type': 'application/json'}
    if api_key:
        headers['Authorization'] = f'Bearer {api_key}'

    session = requests.Session()
    if is_local:
        session.trust_env = False

    started_at = time.perf_counter()
    try:
        upstream = session.post(endpoint, json=params, headers=headers, timeout=(10, 120))
    except requests.Timeout:
        return jsonify({'error': '模型响应超时，请重试或降低 max_tokens。'}), 504
    except requests.RequestException as error:
        return jsonify({'error': f'无法连接模型接口：{error}'}), 502
    finally:
        session.close()

    duration_ms = round((time.perf_counter() - started_at) * 1000)
    if upstream.status_code >= 400:
        return jsonify({
            'error': _provider_error(upstream),
            'status_code': upstream.status_code,
            'duration_ms': duration_ms,
        }), 502

    try:
        payload = upstream.json()
    except ValueError:
        return jsonify({'error': '模型接口返回了非 JSON 内容。', 'raw_text': upstream.text[:2000]}), 502

    choices = payload.get('choices') if isinstance(payload, dict) else None
    if not choices:
        return jsonify({'error': '模型接口没有返回 choices。', 'raw': payload}), 502

    choice = choices[0] if isinstance(choices[0], dict) else {}
    message = choice.get('message') if isinstance(choice.get('message'), dict) else {}
    content = _message_text(message)
    if not content:
        if message.get('reasoning_content'):
            return jsonify({
                'error': '这次只生成了推理内容，没有正文。把 max_tokens 调高一点再试。',
                'finish_reason': choice.get('finish_reason') or '',
                'raw': payload,
            }), 502
        return jsonify({'error': '模型返回了空内容。', 'raw': payload}), 502

    return jsonify({
        'content': content,
        'reasoning_content': message.get('reasoning_content') or '',
        'finish_reason': choice.get('finish_reason') or '',
        'model': payload.get('model') or model,
        'usage': payload.get('usage') or {},
        'duration_ms': duration_ms,
        'applied': {key: value for key, value in params.items() if key != 'messages'},
        'raw': payload,
    }), 200
