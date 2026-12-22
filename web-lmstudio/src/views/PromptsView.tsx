import { useMemo, useState } from 'react';
import { ArrowUpRight, Plus, Trash2 } from 'lucide-react';
import { useStudio } from '../store';
import { Modal } from '../components/Modal';
import type { PromptTemplate } from '../types';

export function PromptsView() {
  const { state, newConversation, createPrompt, deletePrompt, toast } = useStudio();
  const [newOpen, setNewOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [content, setContent] = useState('');
  const [tag, setTag] = useState('我的');

  const ordered = useMemo(
    () => [...state.prompts].sort((a, b) => Number(Boolean(b.featured)) - Number(Boolean(a.featured))),
    [state.prompts],
  );

  const usePrompt = (prompt: PromptTemplate) => {
    newConversation({ draft: prompt.content.replace('{{input}}', '').replace(/\s+$/, '') });
    toast('模板已填入输入框', 'success');
  };

  const closeAndReset = () => {
    setNewOpen(false);
    setTitle('');
    setDescription('');
    setContent('');
    setTag('我的');
  };

  const submit = () => {
    if (!title.trim() || !content.trim()) {
      toast('请至少填写标题和指令正文');
      return;
    }
    createPrompt({
      title: title.trim(),
      description: description.trim() || '一条保存在本机的自定义提示词。',
      content: content.trim(),
      tag: tag.trim() || '我的',
    });
    closeAndReset();
  };

  return (
    <div className="page-view">
      <div className="page-inner">
        <div className="page-heading">
          <div>
            <p className="eyebrow">PROMPT LIBRARY</p>
            <h1>
              提示词<span className="heading-dot">.</span>
            </h1>
            <p className="page-lede">把常用的指令留在本机。用的时候，只需补上材料。</p>
          </div>
          <button type="button" className="btn btn-primary btn-sm" onClick={() => setNewOpen(true)}>
            <Plus size={15} />
            新建提示词
          </button>
        </div>

        <div className="prompt-tip">
          <span className="eyebrow">HOW IT WORKS</span>
          <p>
            点击“使用模板”会新建一段对话，并把指令预填到输入框。
            <code>{'{{input}}'}</code> 之后会被替换成你粘贴的材料；侧边栏里还会用到{' '}
            <code>{'{{selection}}'}</code> 和 <code>{'{{page}}'}</code>。
          </p>
        </div>

        <div className="prompt-grid">
          {ordered.map((prompt) => (
            <article
              key={prompt.id}
              className={`prompt-card ${prompt.featured ? 'is-featured' : ''}`}
            >
              <div className="prompt-card-top">
                <span className="prompt-index">
                  {String(ordered.indexOf(prompt) + 1).padStart(2, '0')} / {prompt.tag}
                </span>
                {!prompt.builtin && (
                  <button
                    type="button"
                    className="icon-btn icon-btn-small"
                    aria-label={`删除提示词：${prompt.title}`}
                    onClick={() => deletePrompt(prompt.id)}
                  >
                    <Trash2 size={14} />
                  </button>
                )}
              </div>
              <h2>{prompt.title}</h2>
              <p className="prompt-desc">{prompt.description}</p>
              <pre className="prompt-excerpt">{prompt.content}</pre>
              <div className="prompt-card-foot">
                <span>{prompt.content.replace(/\{\{[^}]+\}\}/g, '').trim().length} 字</span>
                <button type="button" className="btn btn-sm" onClick={() => usePrompt(prompt)}>
                  使用模板
                  <ArrowUpRight size={14} />
                </button>
              </div>
            </article>
          ))}
          <button type="button" className="prompt-add" onClick={() => setNewOpen(true)}>
            <span className="prompt-add-icon">
              <Plus size={20} />
            </span>
            <strong>新建提示词</strong>
            <span>把你反复用到的那段话留在本机。</span>
          </button>
        </div>

        <p className="library-footnote">
          提示词和对话历史一样只保存在这个浏览器；原型阶段不上传，也不做跨设备同步。
        </p>
      </div>

      <Modal
        open={newOpen}
        onClose={closeAndReset}
        eyebrow="NEW PROMPT"
        title="新建提示词"
        width={560}
      >
        <div className="prompt-form">
          <label className="form-field">
            <span>标题</span>
            <input
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              placeholder="例如：把需求评审意见归类"
              maxLength={40}
            />
          </label>
          <label className="form-field">
            <span>什么时候用它</span>
            <input
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              placeholder="一句话说明它能帮你做什么"
              maxLength={90}
            />
          </label>
          <label className="form-field">
            <span>指令正文</span>
            <textarea
              value={content}
              onChange={(event) => setContent(event.target.value)}
              rows={7}
              placeholder="写清楚要模型做什么、按什么格式输出。可以留一个 {{input}} 占位。"
            />
          </label>
          <label className="form-field form-field-short">
            <span>标签</span>
            <input value={tag} onChange={(event) => setTag(event.target.value)} maxLength={10} />
          </label>
          <div className="form-actions">
            <button type="button" className="btn btn-ghost" onClick={closeAndReset}>
              取消
            </button>
            <button type="button" className="btn btn-primary" onClick={submit}>
              保存提示词
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
