import { useEffect, useState } from 'react';
import type { PageId } from '../store/appStore.ts';

type ReviewStatus = 'opened' | 'reviewed';
type ReviewPages = Partial<Record<PageId, ReviewStatus>>;
type ProjectReview = { pages: ReviewPages; lastPage?: PageId };

function storageKey(projectId: string) {
  return `aidc:workspace-review:${projectId}`;
}

function readReview(projectId: string, pageOrder: readonly PageId[]): ProjectReview {
  try {
    const stored = JSON.parse(localStorage.getItem(storageKey(projectId)) ?? 'null') as ProjectReview | null;
    const pages: ReviewPages = {};
    for (const page of pageOrder) {
      const status = stored?.pages?.[page];
      if (status === 'opened' || status === 'reviewed') pages[page] = status;
    }
    const lastPage = stored?.lastPage;
    return lastPage && pageOrder.includes(lastPage) ? { pages, lastPage } : { pages };
  } catch {
    return { pages: {} };
  }
}

export function useWorkspaceReview(projectId: string, page: PageId, active: boolean, pageOrder: readonly PageId[]) {
  const [reviews, setReviews] = useState<Record<string, ProjectReview>>({});
  const review = reviews[projectId] ?? readReview(projectId, pageOrder);

  useEffect(() => {
    if (!active) return;
    setReviews(previous => {
      const current = previous[projectId] ?? readReview(projectId, pageOrder);
      const lastPage = page === 'overview' ? current.lastPage : page;
      if (current.pages[page] && current.lastPage === lastPage) return previous;
      return {
        ...previous,
        [projectId]: { pages: { ...current.pages, [page]: current.pages[page] ?? 'opened' }, lastPage },
      };
    });
  }, [active, page, pageOrder, projectId]);

  const localReview = reviews[projectId];
  useEffect(() => {
    if (!localReview) return;
    try {
      localStorage.setItem(storageKey(projectId), JSON.stringify(localReview));
    } catch {
      // The session retains progress even when browser storage is unavailable.
    }
  }, [localReview, projectId]);

  const reviewed = pageOrder.filter(item => review.pages[item] === 'reviewed').length;
  const index = pageOrder.indexOf(page);
  const next = [...pageOrder.slice(index + 1), ...pageOrder.slice(0, index)].find(item => review.pages[item] !== 'reviewed');

  return {
    pages: review.pages,
    reviewed,
    position: index + 1,
    next,
    resume: page === 'overview' && review.lastPage !== page ? review.lastPage : undefined,
    toggleReviewed() {
      if (!active) return;
      setReviews(previous => {
        const current = previous[projectId] ?? readReview(projectId, pageOrder);
        const status = current.pages[page] === 'reviewed' ? 'opened' : 'reviewed';
        return { ...previous, [projectId]: { ...current, pages: { ...current.pages, [page]: status } } };
      });
    },
  };
}
