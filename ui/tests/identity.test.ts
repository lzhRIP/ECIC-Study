import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  applyProfileUpdate,
  getIdentityCapabilities,
  getProfileFields,
  isProfileDirty,
  syncSessionUser,
  type IdentityUser,
} from '../src/lib/identity.ts';

const guest: IdentityUser = {
  id: 42,
  username: 'guest-test',
  email: 'guest@example.test',
  role: 'guest',
  nickname: '访客',
  grade: 'g10',
  club_name: '摄影社',
};

const guestWithProfile: IdentityUser = {
  ...guest,
  uid: 'profile-id',
  description: '个人简介',
};

const claimed: IdentityUser = {
  ...guest,
  username: 'member',
  email: 'member@example.test',
  role: 'student',
  nickname: '新成员',
};

test('推导未建立会话、访客、普通账号和管理员的能力', () => {
  assert.deepEqual(getIdentityCapabilities(null), { isGuest: false, canWrite: false, isAdmin: false });
  assert.deepEqual(getIdentityCapabilities(guest), { isGuest: true, canWrite: false, isAdmin: false });
  assert.deepEqual(getIdentityCapabilities(claimed), { isGuest: false, canWrite: true, isAdmin: false });
  assert.deepEqual(getIdentityCapabilities({ ...claimed, role: 'admin' }), {
    isGuest: false, canWrite: true, isAdmin: true,
  });
});

test('访客认领后立即获得写入能力，刷新同一账号时保留已加载的资料', () => {
  const initial = syncSessionUser(null, guestWithProfile);
  assert.equal(getIdentityCapabilities(initial).canWrite, false);

  const afterClaim = syncSessionUser(initial, claimed);
  assert.equal(getIdentityCapabilities(afterClaim).canWrite, true);
  assert.equal(afterClaim?.username, 'member');

  const afterRefresh = syncSessionUser(afterClaim, { ...claimed, grade: 'g11' });
  assert.equal(afterRefresh?.uid, guestWithProfile.uid);
  assert.equal(afterRefresh?.description, guestWithProfile.description);
  assert.equal(afterRefresh?.grade, 'g11');
  assert.equal(afterRefresh?.nickname, claimed.nickname);

  const anotherAccount = { ...guest, id: 43 };
  assert.deepEqual(syncSessionUser(afterRefresh, anotherAccount), anotherAccount);
  assert.equal(syncSessionUser(afterRefresh, null), null);
});

test('把保存结果合并到当前身份，供头部和个人资料读取', () => {
  const saved = { nickname: '新昵称', description: '更新后的简介', grade: 'g12', club_name: '' };
  const updated = applyProfileUpdate(guestWithProfile, guest.id, saved);
  assert.ok(updated);
  assert.equal(updated.nickname, saved.nickname);
  assert.deepEqual(getProfileFields(updated), saved);
  assert.equal(updated.uid, guestWithProfile.uid);
  assert.deepEqual(getIdentityCapabilities(updated), getIdentityCapabilities(guest));
  assert.equal(applyProfileUpdate(guestWithProfile, 43, saved), guestWithProfile);
  assert.equal(applyProfileUpdate(null, guest.id, saved), null);
});

test('认领后的完整资料快照保持干净，并保留实际的未保存修改', () => {
  const afterClaim = syncSessionUser(guestWithProfile, claimed);
  assert.ok(afterClaim);
  const savedSnapshot = getProfileFields(afterClaim);
  assert.deepEqual(savedSnapshot, {
    nickname: claimed.nickname,
    description: guestWithProfile.description,
    grade: guestWithProfile.grade,
    club_name: guestWithProfile.club_name,
  });
  assert.equal(isProfileDirty(savedSnapshot, { ...savedSnapshot }), false);
  assert.equal(isProfileDirty(savedSnapshot, { ...savedSnapshot, grade: 'g12' }), true);
  assert.equal(isProfileDirty(savedSnapshot, { ...savedSnapshot, club_name: '' }), true);
  assert.equal(isProfileDirty(savedSnapshot, { ...savedSnapshot, description: '' }), true);
  assert.equal(isProfileDirty(savedSnapshot, { ...savedSnapshot, nickname: '自定义昵称' }), true);
});
