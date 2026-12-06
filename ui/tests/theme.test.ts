import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';

import { applyTheme, persistTheme, readTheme, THEMES } from '../src/lib/theme.ts';

function createStorage(initial: Record<string, string> = {}) {
  const values = new Map(Object.entries(initial));
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value); },
  };
}

function createDocument() {
  const classes = new Set(['existing']);
  const style = { colorScheme: '' };
  const dataset = { theme: '' };
  const meta = {
    content: '',
    setAttribute(_name: string, value: string) { this.content = value; },
  };
  const document = {
    documentElement: {
      classList: {
        toggle(name: string, enabled: boolean) {
          if (enabled) classes.add(name);
          else classes.delete(name);
        },
      },
      style,
      dataset,
    },
    querySelector(selector: string) {
      assert.equal(selector, 'meta[name="theme-color"]');
      return meta;
    },
  };
  return { document, classes, style, dataset, meta };
}

test('默认使用暖纸，且在 Node 中可直接调用', () => {
  assert.equal(readTheme(), 'paper');
  assert.equal(readTheme(createStorage()), 'paper');
  assert.doesNotThrow(() => persistTheme('light'));
  assert.doesNotThrow(() => applyTheme('dark'));
});

test('没有新版设置时读取旧版 JSON 布尔值，保存后优先使用新版设置', () => {
  const storage = createStorage({ darkMode: JSON.stringify(true) });
  assert.equal(readTheme(storage), 'dark');
  assert.equal(readTheme(createStorage({ darkMode: JSON.stringify(false) })), 'paper');
  persistTheme('light', storage);
  assert.equal(storage.getItem('theme'), 'light');
  assert.equal(readTheme(storage), 'light');
});

test('非法值或不可用的存储回落到暖纸', () => {
  for (const theme of ['sepia', '', 'null', 'constructor']) {
    assert.equal(readTheme(createStorage({ theme, darkMode: 'true' })), 'paper');
  }
  assert.equal(readTheme(createStorage({ darkMode: '"true"' })), 'paper');
  const blocked = () => { throw new Error('Storage unavailable'); };
  assert.equal(readTheme({ getItem: blocked }), 'paper');
  assert.doesNotThrow(() => persistTheme('light', { setItem: blocked }));
});

test('切换主题时 class 互斥，同时更新属性、原生配色和 meta', () => {
  const target = createDocument();
  for (const theme of ['dark', 'light', 'dark', 'paper'] as const) {
    applyTheme(theme, target.document as unknown as Document);
    assert.equal(target.classes.has('dark'), theme === 'dark');
    assert.equal(target.classes.has('theme-light'), theme === 'light');
    assert.equal(target.classes.has('existing'), true);
    assert.equal(target.dataset.theme, theme);
    assert.equal(target.style.colorScheme, theme === 'dark' ? 'dark' : 'light');
    assert.equal(target.meta.content, THEMES[theme].themeColor);
  }
});

test('首屏脚本与 React 使用相同的主题规则', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const script = html.match(/<head>[\s\S]*?<script>([\s\S]*?)<\/script>/)?.[1];
  assert.ok(script);

  for (const storage of [
    createStorage(),
    createStorage({ darkMode: 'true' }),
    createStorage({ darkMode: 'false' }),
    createStorage({ theme: 'paper', darkMode: 'true' }),
    createStorage({ theme: 'light', darkMode: 'true' }),
    createStorage({ theme: 'dark' }),
    createStorage({ theme: 'invalid', darkMode: 'true' }),
    { getItem() { throw new Error('Storage unavailable'); } },
  ]) {
    const target = createDocument();
    runInNewContext(script, { document: target.document, localStorage: storage });

    const expected = createDocument();
    applyTheme(readTheme(storage), expected.document as unknown as Document);
    assert.deepEqual(target.classes, expected.classes);
    assert.deepEqual(target.dataset, expected.dataset);
    assert.deepEqual(target.style, expected.style);
    assert.equal(target.meta.content, expected.meta.content);
  }
});
