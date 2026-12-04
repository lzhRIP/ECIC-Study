import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { BookPlus, Database, ImagePlus, SlidersHorizontal, Trash2, UserRound } from 'lucide-react';
import type { CustomBook, VocabBook, VocabWord } from './types';
import { getCachedWordBooks, loadWordBooks } from './book-loader';
import {
  clearAllVocabData,
  clearBookProgress,
  clearKnownWords,
  getBookProgress,
  getCustomBooks,
  getFlowSettings,
  getProfile,
  saveCustomBooks,
  saveFlowSettings,
  saveProfile,
} from './store';
import { getKnownSet } from './word-status';
import { readImageFile, safeGet, safeSet } from './storage';
import { usePageShow } from './use-page-show';
import { useToast } from '@/components/ui/toast-context';
import { EmptyState, Modal, PageHead, Panel, Switch, VocabNav } from './components';

const TABS = [
  { key: 'profile', label: '资料', icon: UserRound },
  { key: 'study', label: '流程', icon: SlidersHorizontal },
  { key: 'books', label: '词书', icon: BookPlus },
  { key: 'data', label: '数据', icon: Database },
];

type TabKey = 'profile' | 'study' | 'books' | 'data';

export function VocabSettingsPage() {
  const navigate = useNavigate();
  const { toast } = useToast();
  const [searchParams, setSearchParams] = useSearchParams();
  const rawTab = searchParams.get('tab');
  const activeTab: TabKey = rawTab === 'study' || rawTab === 'books' || rawTab === 'data' ? rawTab : 'profile';

  const [profile, setProfile] = useState(getProfile());
  const [flows, setFlows] = useState(getFlowSettings());
  const [books, setBooks] = useState<VocabBook[]>(getCachedWordBooks());
  const [customBooks, setCustomBooks] = useState<CustomBook[]>(getCustomBooks());
  const [selectedBookId, setSelectedBookId] = useState(getCustomBooks()[0]?.id || '');
  const [newBookTitle, setNewBookTitle] = useState('');
  const [newBookCover, setNewBookCover] = useState('');
  const [newWord, setNewWord] = useState('');
  const [newTranslation, setNewTranslation] = useState('');
  const [newSentence, setNewSentence] = useState('');
  const [legacyWords, setLegacyWords] = useState<VocabWord[]>(safeGet<VocabWord[]>('custom_words', []));
  const [knownWords, setKnownWords] = useState<string[]>(Array.from(getKnownSet()).sort());
  const [selectedKnown, setSelectedKnown] = useState<string[]>([]);
  const [clearInput, setClearInput] = useState('');
  const [deleteBook, setDeleteBook] = useState<CustomBook | null>(null);

  const reload = () => {
    setProfile(getProfile());
    setFlows(getFlowSettings());
    setCustomBooks(getCustomBooks());
    setLegacyWords(safeGet<VocabWord[]>('custom_words', []));
    setKnownWords(Array.from(getKnownSet()).sort());
    loadWordBooks().then(setBooks).catch(() => undefined);
  };

  usePageShow(reload);

  const setTab = (tab: TabKey) => {
    setSearchParams({ tab });
    reload();
  };

  const saveProfileFields = () => {
    saveProfile(profile);
    toast({ title: '资料已保存', variant: 'success' });
  };

  const changeAvatar = async (file: File | undefined) => {
    if (!file) return;
    try {
      const dataUrl = await readImageFile(file, 512, 512, 0.82);
      const next = { ...profile, avatar: dataUrl };
      setProfile(next);
      saveProfile({ avatar: dataUrl });
      toast({ title: '头像已更新', variant: 'success' });
    } catch {
      toast({ title: '头像处理失败', description: '换一张图片再试。', variant: 'error' });
    }
  };

  const updateFlow = (key: 'flow1' | 'flow2' | 'flow3', value: boolean) => {
    const next = { ...flows, [key]: value };
    if (!next.flow1 && !next.flow2 && !next.flow3) {
      toast({ title: '至少保留一个流程', description: '三个都关掉就没法开始学习了。', variant: 'info' });
      return;
    }
    setFlows(next);
    saveFlowSettings(next);
  };

  const updateFillMode = (mode: 1 | 2) => {
    const next = { ...flows, fillMode: mode };
    setFlows(next);
    saveFlowSettings(next);
  };

  const changeCover = async (file: File | undefined) => {
    if (!file) return;
    try {
      setNewBookCover(await readImageFile(file, 800, 480, 0.8));
    } catch {
      toast({ title: '封面处理失败', description: '换一张图片再试。', variant: 'error' });
    }
  };

  const createBook = () => {
    const title = newBookTitle.trim();
    if (!title) {
      toast({ title: '先写一个词书名字', variant: 'info' });
      return;
    }
    const book: CustomBook = {
      id: 'custom_' + Date.now(),
      title,
      cover: newBookCover,
      words: [],
      createdAt: Date.now(),
    };
    const next = [book, ...customBooks];
    saveCustomBooks(next);
    setCustomBooks(next);
    setSelectedBookId(book.id);
    setNewBookTitle('');
    setNewBookCover('');
    toast({ title: '词书已创建', variant: 'success' });
  };

  const activeBook = customBooks.find((book) => book.id === selectedBookId) || customBooks[0];

  const updateActiveBook = (updater: (book: CustomBook) => CustomBook) => {
    if (!activeBook) return;
    const next = customBooks.map((book) => book.id === activeBook.id ? updater(book) : book);
    saveCustomBooks(next);
    setCustomBooks(next);
  };

  const addWord = () => {
    if (!activeBook) return;
    const word = newWord.trim();
    const translation = newTranslation.trim();
    if (!word || !translation) {
      toast({ title: '单词和释义都要填', variant: 'info' });
      return;
    }
    if (word.length > 50 || translation.length > 200) {
      toast({ title: '内容太长', variant: 'info' });
      return;
    }
    if (activeBook.words.some((item) => item.word.toLowerCase() === word.toLowerCase())) {
      toast({ title: '这个词已经在词书里了', variant: 'info' });
      return;
    }
    updateActiveBook((book) => ({
      ...book,
      words: [...book.words, {
        word,
        translation,
        en_def: '',
        sentences: newSentence.trim() ? [newSentence.trim()] : [],
      }],
    }));
    setNewWord('');
    setNewTranslation('');
    setNewSentence('');
    toast({ title: '单词已加入', variant: 'success' });
  };

  const removeWord = (word: string) => {
    updateActiveBook((book) => ({ ...book, words: book.words.filter((item) => item.word !== word) }));
  };

  const confirmDeleteBook = () => {
    if (!deleteBook) return;
    const next = customBooks.filter((book) => book.id !== deleteBook.id);
    saveCustomBooks(next);
    setCustomBooks(next);
    setSelectedBookId(next[0]?.id || '');
    setDeleteBook(null);
    toast({ title: '词书已删除', variant: 'success' });
  };

  const addLegacyWord = () => {
    const word = newWord.trim();
    const translation = newTranslation.trim();
    if (!word || !translation) {
      toast({ title: '单词和释义都要填', variant: 'info' });
      return;
    }
    if (legacyWords.some((item) => item.word.toLowerCase() === word.toLowerCase())) {
      toast({ title: '这个词已经在生词本里了', variant: 'info' });
      return;
    }
    const next = [...legacyWords, { word, translation, en_def: '', sentences: [] }];
    safeSet('custom_words', next);
    setLegacyWords(next);
    setNewWord('');
    setNewTranslation('');
    toast({ title: '已加入生词本', variant: 'success' });
  };

  const removeLegacyWord = (word: string) => {
    const next = legacyWords.filter((item) => item.word !== word);
    safeSet('custom_words', next);
    setLegacyWords(next);
  };

  const toggleKnown = (word: string) => {
    setSelectedKnown((current) => current.includes(word) ? current.filter((item) => item !== word) : [...current, word]);
  };

  const removeSelectedKnown = () => {
    if (!selectedKnown.length) return;
    const removed = clearKnownWords(selectedKnown);
    setSelectedKnown([]);
    setKnownWords(Array.from(getKnownSet()).sort());
    toast({ title: '已取消 ' + removed + ' 个标熟', variant: 'success' });
  };

  const allBooks: Array<VocabBook | CustomBook> = [...books, ...customBooks];
  const clearAll = () => {
    if (clearInput !== '确认清空') {
      toast({ title: '请输入“确认清空”', variant: 'info' });
      return;
    }
    clearAllVocabData();
    setClearInput('');
    setKnownWords([]);
    setSelectedKnown([]);
    toast({ title: '词汇数据已清空', variant: 'success' });
    navigate('/vocab');
  };

  return (
    <div className="vocab-page">
      <VocabNav />
      <PageHead title="设置" description="资料、学习流程、自制词书和本地数据。" />

      <div className="vocab-settings-tabs">
        {TABS.map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.key}
              type="button"
              className={activeTab === item.key ? 'vocab-settings-tab is-active' : 'vocab-settings-tab'}
              onClick={() => setTab(item.key as TabKey)}
            >
              <Icon className="h-4 w-4" />
              {item.label}
            </button>
          );
        })}
      </div>

      {activeTab === 'profile' ? (
        <div className="vocab-settings-stack">
          <Panel>
            <div className="vocab-panel-heading">
              <div>
                <h2 className="vocab-panel-title">头像</h2>
                <p className="vocab-muted">只保存在这个浏览器，压缩后存为本地图片。</p>
              </div>
            </div>
            <div className="vocab-avatar-editor">
              <span className="vocab-avatar vocab-avatar-lg">
                {profile.avatar ? <img src={profile.avatar} alt="" /> : <span>{profile.nickname ? profile.nickname.slice(0, 1) : '词'}</span>}
              </span>
              <div className="vocab-avatar-actions">
                <label className="vocab-btn vocab-btn-outline">
                  <ImagePlus className="h-4 w-4" />
                  换头像
                  <input type="file" accept="image/*" className="sr-only" onChange={(event) => void changeAvatar(event.target.files?.[0])} />
                </label>
                {profile.avatar ? (
                  <button type="button" className="vocab-btn vocab-btn-quiet" onClick={() => {
                    const next = { ...profile, avatar: '' };
                    setProfile(next);
                    saveProfile({ avatar: '' });
                  }}>
                    移除
                  </button>
                ) : null}
              </div>
            </div>
          </Panel>

          <Panel>
            <div className="vocab-form-grid">
              <label className="vocab-field">
                <span>昵称</span>
                <input className="vocab-input" value={profile.nickname} onChange={(event) => setProfile({ ...profile, nickname: event.target.value })} placeholder="留空也可以" maxLength={30} />
              </label>
              <label className="vocab-field">
                <span>手机或微信</span>
                <input className="vocab-input" value={profile.phone} onChange={(event) => setProfile({ ...profile, phone: event.target.value })} placeholder="选填" maxLength={40} />
              </label>
              <label className="vocab-field">
                <span>微信号</span>
                <input className="vocab-input" value={profile.wechat} onChange={(event) => setProfile({ ...profile, wechat: event.target.value })} placeholder="选填" maxLength={40} />
              </label>
            </div>
            <div className="vocab-form-actions">
              <button type="button" className="vocab-btn vocab-btn-primary" onClick={saveProfileFields}>保存资料</button>
            </div>
          </Panel>
        </div>
      ) : null}

      {activeTab === 'study' ? (
        <div className="vocab-settings-stack">
          <Panel>
            <div className="vocab-panel-heading">
              <div>
                <h2 className="vocab-panel-title">学习流程</h2>
                <p className="vocab-muted">至少保留一个。设置会自动保存。</p>
              </div>
            </div>
            <div className="vocab-switch-list">
              <div className="vocab-switch-row">
                <div><strong>浏览</strong><span>先看一遍单词，看到释义后标熟或跳过。</span></div>
                <Switch checked={flows.flow1} onChange={(value) => updateFlow('flow1', value)} label="浏览流程" />
              </div>
              <div className="vocab-switch-row">
                <div><strong>选择</strong><span>四选一，选出正确的中文释义。</span></div>
                <Switch checked={flows.flow2} onChange={(value) => updateFlow('flow2', value)} label="选择流程" />
              </div>
              <div className="vocab-switch-row">
                <div><strong>填空</strong><span>把单词填回原句，答错会进复盘。</span></div>
                <Switch checked={flows.flow3} onChange={(value) => updateFlow('flow3', value)} label="填空流程" />
              </div>
            </div>
          </Panel>

          <Panel>
            <div className="vocab-panel-heading">
              <div>
                <h2 className="vocab-panel-title">填空出题</h2>
                <p className="vocab-muted">选择每轮用多少条例句。</p>
              </div>
            </div>
            <div className="vocab-radio-list">
              <button type="button" className={flows.fillMode === 1 ? 'vocab-radio-row is-active' : 'vocab-radio-row'} onClick={() => updateFillMode(1)}>
                <span className="vocab-radio-dot" />
                <span><strong>每个词一条</strong><span>每个单词随机抽一条例句，题量小一点。</span></span>
              </button>
              <button type="button" className={flows.fillMode === 2 ? 'vocab-radio-row is-active' : 'vocab-radio-row'} onClick={() => updateFillMode(2)}>
                <span className="vocab-radio-dot" />
                <span><strong>全部例句</strong><span>所有例句都出题，覆盖更完整。</span></span>
              </button>
            </div>
          </Panel>
        </div>
      ) : null}

      {activeTab === 'books' ? (
        <div className="vocab-settings-stack">
          <Panel>
            <div className="vocab-panel-heading">
              <div>
                <h2 className="vocab-panel-title">新建词书</h2>
                <p className="vocab-muted">封面可以选图片，会压缩后再保存。</p>
              </div>
            </div>
            <div className="vocab-book-create">
              <div className="vocab-cover-preview">
                {newBookCover ? <img src={newBookCover} alt="" /> : <BookPlus className="h-5 w-5" />}
              </div>
              <div className="vocab-book-create-fields">
                <input className="vocab-input" value={newBookTitle} onChange={(event) => setNewBookTitle(event.target.value)} placeholder="词书名字" maxLength={40} />
                <div className="flex flex-wrap gap-2">
                  <label className="vocab-btn vocab-btn-outline">
                    <ImagePlus className="h-4 w-4" />
                    选封面
                    <input type="file" accept="image/*" className="sr-only" onChange={(event) => void changeCover(event.target.files?.[0])} />
                  </label>
                  <button type="button" className="vocab-btn vocab-btn-primary" onClick={createBook}>创建</button>
                </div>
              </div>
            </div>
          </Panel>

          {customBooks.length ? (
            <Panel>
              <div className="vocab-panel-heading">
                <div>
                  <h2 className="vocab-panel-title">管理词书</h2>
                  <p className="vocab-muted">选一本，往里面加词。</p>
                </div>
                {activeBook ? (
                  <button type="button" className="vocab-btn vocab-btn-danger vocab-btn-sm" onClick={() => setDeleteBook(activeBook)}>
                    <Trash2 className="h-3.5 w-3.5" />
                    删除词书
                  </button>
                ) : null}
              </div>

              <div className="vocab-book-tabs">
                {customBooks.map((book) => (
                  <button key={book.id} type="button" className={activeBook?.id === book.id ? 'vocab-book-tab is-active' : 'vocab-book-tab'} onClick={() => setSelectedBookId(book.id)}>
                    {book.cover ? <img src={book.cover} alt="" /> : <span>{book.title.slice(0, 1)}</span>}
                    {book.title}
                  </button>
                ))}
              </div>

              {activeBook ? (
                <>
                  <div className="vocab-word-form">
                    <input className="vocab-input" placeholder="单词" value={newWord} onChange={(event) => setNewWord(event.target.value)} maxLength={50} />
                    <input className="vocab-input" placeholder="中文释义" value={newTranslation} onChange={(event) => setNewTranslation(event.target.value)} maxLength={200} />
                    <input className="vocab-input" placeholder="例句（选填，用 ______ 表示空）" value={newSentence} onChange={(event) => setNewSentence(event.target.value)} maxLength={300} />
                    <button type="button" className="vocab-btn vocab-btn-primary" onClick={addWord}>加入</button>
                  </div>

                  {activeBook.words.length ? (
                    <div className="vocab-manage-words">
                      {activeBook.words.map((word) => (
                        <div key={word.word} className="vocab-manage-word">
                          <div><strong>{word.word}</strong><span>{word.translation}</span></div>
                          <button type="button" className="vocab-icon-btn" onClick={() => removeWord(word.word)} aria-label="删除单词">
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <EmptyState title="这本词书还是空的" description="在上面加第一个词。" />
                  )}
                </>
              ) : null}
            </Panel>
          ) : (
            <Panel><EmptyState title="还没有自制词书" description="先给词书起个名字。" /></Panel>
          )}

          <Panel>
            <div className="vocab-panel-heading">
              <div>
                <h2 className="vocab-panel-title">零散生词</h2>
                <p className="vocab-muted">旧版“自制单词”数据放在这里，仍然是 custom_words。</p>
              </div>
            </div>
            <div className="vocab-word-form is-compact">
              <input className="vocab-input" placeholder="单词" value={newWord} onChange={(event) => setNewWord(event.target.value)} maxLength={50} />
              <input className="vocab-input" placeholder="中文释义" value={newTranslation} onChange={(event) => setNewTranslation(event.target.value)} maxLength={200} />
              <button type="button" className="vocab-btn vocab-btn-outline" onClick={addLegacyWord}>加入</button>
            </div>
            {legacyWords.length ? (
              <div className="vocab-manage-words">
                {legacyWords.map((word) => (
                  <div key={word.word} className="vocab-manage-word">
                    <div><strong>{word.word}</strong><span>{word.translation}</span></div>
                    <button type="button" className="vocab-icon-btn" onClick={() => removeLegacyWord(word.word)} aria-label="删除生词">
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            ) : null}
          </Panel>
        </div>
      ) : null}

      {activeTab === 'data' ? (
        <div className="vocab-settings-stack">
          <Panel>
            <div className="vocab-panel-heading">
              <div>
                <h2 className="vocab-panel-title">已标熟</h2>
                <p className="vocab-muted">取消后会重新进入学习流程。</p>
              </div>
              <button type="button" className="vocab-btn vocab-btn-danger vocab-btn-sm" disabled={!selectedKnown.length} onClick={removeSelectedKnown}>
                取消标熟 {selectedKnown.length || ''}
              </button>
            </div>
            {knownWords.length ? (
              <div className="vocab-known-list">
                {knownWords.map((word) => {
                  const checked = selectedKnown.includes(word);
                  return (
                    <button key={word} type="button" className={checked ? 'vocab-known-item is-checked' : 'vocab-known-item'} onClick={() => toggleKnown(word)}>
                      <span className={checked ? 'vocab-check is-checked' : 'vocab-check'}>{checked ? '✓' : ''}</span>
                      {word}
                    </button>
                  );
                })}
              </div>
            ) : (
              <EmptyState title="还没有标熟的词" description="浏览时点“已会，标熟”就会出现在这里。" />
            )}
          </Panel>

          <Panel>
            <div className="vocab-panel-heading">
              <div>
                <h2 className="vocab-panel-title">词书进度</h2>
                <p className="vocab-muted">只清学习进度，已经标熟的词不会回退。</p>
              </div>
            </div>
            <div className="vocab-progress-book-list">
              {allBooks.map((book) => {
                const progress = getBookProgress(book);
                return (
                  <div key={String(book.id)} className="vocab-progress-book-row">
                    <div><strong>{book.title}</strong><span>{progress.learnedCount} / {progress.totalWords}</span></div>
                    <button type="button" className="vocab-btn vocab-btn-quiet vocab-btn-sm" onClick={() => {
                      clearBookProgress(book, allBooks);
                      toast({ title: '已清空《' + book.title + '》进度', variant: 'success' });
                    }}>
                      清空
                    </button>
                  </div>
                );
              })}
            </div>
          </Panel>

          <Panel className="vocab-danger-panel">
            <div className="vocab-panel-heading">
              <div>
                <h2 className="vocab-panel-title">清空词汇数据</h2>
                <p className="vocab-muted">会删掉打卡、掌握状态、错题、自制词书和词汇资料，不影响 ECIC 登录。</p>
              </div>
            </div>
            <div className="vocab-danger-form">
              <input className="vocab-input" placeholder="输入“确认清空”" value={clearInput} onChange={(event) => setClearInput(event.target.value)} />
              <button type="button" className="vocab-btn vocab-btn-danger" onClick={clearAll}>清空</button>
            </div>
          </Panel>
        </div>
      ) : null}

      <Modal
        open={Boolean(deleteBook)}
        title="删除词书"
        description={deleteBook ? '会删除《' + deleteBook.title + '》和里面的词。' : ''}
        onClose={() => setDeleteBook(null)}
        footer={
          <>
            <button type="button" className="vocab-btn vocab-btn-quiet" onClick={() => setDeleteBook(null)}>取消</button>
            <button type="button" className="vocab-btn vocab-btn-danger" onClick={confirmDeleteBook}>删除</button>
          </>
        }
      >
        <p className="vocab-muted">这个操作不可撤销。</p>
      </Modal>
    </div>
  );
}
