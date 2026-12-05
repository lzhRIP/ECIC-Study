import { useState } from 'react';
import { Link } from 'react-router-dom';
import axios from 'axios';
import { Check, CheckCircle2, Loader2, Lock, ArrowLeft } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { PageHeader } from '@/components/ui/page-header';
import { Textarea } from '@/components/ui/textarea';
import { useToast } from '@/components/ui/toast-context';
import { submitFeedback } from '@/services/feedbackApi';

const MAX_LENGTH = 2000;
const MIN_LENGTH = 5;

export function FeedbackPage() {
  const { toast } = useToast();
  const [content, setContent] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState(false);

  const trimmed = content.trim();

  const handleSubmit = async () => {
    if (submitting) return;
    if (trimmed.length < MIN_LENGTH) {
      toast({ title: `至少写 ${MIN_LENGTH} 个字` });
      return;
    }
    setSubmitting(true);
    try {
      await submitFeedback({ content: trimmed });
      setContent('');
      setDone(true);
    } catch (error) {
      const message = axios.isAxiosError(error)
        ? (error.response?.data as { msg?: string } | undefined)?.msg
        : '';
      toast({
        title: '没有提交成功',
        description: message || '请稍后再试。',
        variant: 'error',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const backLink = (
    <Link
      to="/"
      className="inline-flex items-center gap-2 text-[11.5px] text-[#8e836f] transition-colors hover:text-[#3b362e] dark:text-[#988e7c] dark:hover:text-[#dfdad0]"
    >
      <ArrowLeft className="h-3.5 w-3.5" />
      返回主页
    </Link>
  );

  if (done) {
    return (
      <div className="mx-auto w-full max-w-[720px] pb-20">
        <div className="pt-6">{backLink}</div>
        <PageHeader title="意见共享箱" />
        <div className="paper-card mt-6 px-6 py-14 text-center sm:px-10">
          <span className="mx-auto grid h-12 w-12 place-items-center rounded-full bg-[#E9F0EA] text-[#3C5A4A] dark:bg-[#1B2620] dark:text-[#9CC0AA]">
            <CheckCircle2 className="h-6 w-6" />
          </span>
          <p className="mt-4 text-[15px] font-medium text-[#1C1B18] dark:text-[#F3EDE3]">已提交</p>
          <div className="mt-6 flex flex-wrap items-center justify-center gap-2">
            <Button size="sm" onClick={() => setDone(false)}>再写一条</Button>
            <Button variant="outline" size="sm" asChild>
              <Link to="/forum">回到自由论坛</Link>
            </Button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-[720px] pb-20">
      <div className="pt-6">{backLink}</div>
      <PageHeader
        title="意见共享箱"
        description="投稿任何关于学习库运营的建议，或任何关于学习部的问题。"
      />

      <div className="paper-card mt-6 px-5 py-6 sm:px-7 sm:py-7">
        <Textarea
          value={content}
          onChange={(event) => setContent(event.target.value.slice(0, MAX_LENGTH))}
          className="min-h-[240px]"
          placeholder="写清楚是哪件事、你希望怎么处理就好。"
          maxLength={MAX_LENGTH}
          data-autofocus
        />

        <div className="mt-3 flex items-center justify-between gap-3">
          <span className="inline-flex items-center gap-1.5 text-[11px] text-[#8B8579] dark:text-[#A9A193]">
            <Lock className="h-3.5 w-3.5" />
            完全匿名
          </span>
          <Button className="shrink-0 gap-1.5 rounded-full px-5" onClick={() => void handleSubmit()} disabled={submitting}>
            {submitting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
            {submitting ? '提交中' : '提交'}
          </Button>
        </div>
      </div>
    </div>
  );
}
