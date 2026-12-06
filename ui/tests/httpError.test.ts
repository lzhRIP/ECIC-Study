import assert from 'node:assert/strict';
import { test } from 'node:test';

import api, { onGuestWriteRequired } from '../src/services/api.ts';
import { getErrorMessage, isForbiddenError, normalizeHttpError } from '../src/services/httpError.ts';

const fallback = '请稍后重试。';
const banMessage = '账号处于封禁状态，解除时间 2026-12-05 08:30（UTC）。';
const guestMessage = '先设置一个自己的 ID 就能发布内容，不需要审核。';

function httpFailure(status: number, data: unknown) {
  return { response: { status, data } };
}

test('保留 write_guard 的封禁提示和解封时间', () => {
  const error = httpFailure(403, { msg: banMessage });
  assert.equal(normalizeHttpError(error).kind, 'banned');
  assert.equal(getErrorMessage(error, fallback), banMessage);
  assert.equal(isForbiddenError(error), true);
});

test('读取论坛校验返回的 error 字段', () => {
  const message = '投票至少需要两个不同选项。';
  const error = httpFailure(400, { error: message });
  assert.equal(normalizeHttpError(error).kind, 'validation');
  assert.equal(getErrorMessage(error, fallback), message);
  assert.equal(getErrorMessage(httpFailure(422, { msg: ' ', error: message }), fallback), message);
});

test('按响应状态区分访客写入、权限不足、未登录和资源不存在', () => {
  const guestError = httpFailure(403, { code: 'guest_write', msg: guestMessage });
  assert.equal(normalizeHttpError(guestError).kind, 'guest_write');
  assert.equal(getErrorMessage(guestError, fallback), guestMessage);
  assert.equal(isForbiddenError(guestError), true);

  const forbidden = httpFailure(403, { msg: '没有管理员权限' });
  assert.equal(normalizeHttpError(forbidden).kind, 'forbidden');
  assert.equal(isForbiddenError(forbidden), true);
  assert.equal(isForbiddenError(httpFailure(401, {})), false);
  assert.equal(normalizeHttpError(httpFailure(401, { code: 'guest_write' })).kind, 'unauthorized');
  assert.equal(normalizeHttpError(httpFailure(404, {})).kind, 'not_found');
});

test('网络错误及无法读取服务端文案的错误使用调用方兜底', () => {
  for (const code of ['ERR_NETWORK', 'ECONNABORTED', 'ETIMEDOUT']) {
    const error = Object.assign(new Error('Transport failed'), { code });
    assert.equal(normalizeHttpError(error).kind, 'network');
    assert.equal(getErrorMessage(error, fallback), fallback);
  }

  for (const error of [undefined, new Error('Internal error'), httpFailure(502, '<html>'), httpFailure(500, { msg: 42 })]) {
    assert.equal(normalizeHttpError(error).kind, 'unknown');
    assert.equal(getErrorMessage(error, fallback), fallback);
  }
});

test('拦截器只派发访客写入通知，取消订阅后停止接收', async () => {
  const guestError = httpFailure(403, { code: 'guest_write', msg: guestMessage });
  let notifications = 0;
  const unsubscribe = onGuestWriteRequired(() => { notifications += 1; });

  function rejectRequest(error: unknown) {
    return assert.rejects(
      api.post('/forum/posts', {}, { adapter: () => Promise.reject(error) }),
      (rejected) => rejected === error,
    );
  }

  try {
    await rejectRequest(httpFailure(403, { msg: banMessage }));
    await rejectRequest(httpFailure(403, { msg: '没有管理员权限' }));
    await rejectRequest(httpFailure(400, { code: 'guest_write' }));
    assert.equal(notifications, 0);

    await rejectRequest(guestError);
    assert.equal(notifications, 1);
  } finally {
    unsubscribe();
  }

  await rejectRequest(guestError);
  assert.equal(notifications, 1);
});
