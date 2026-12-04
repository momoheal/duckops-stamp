import { useLocale } from '../i18n';

export default function PageControls({ page, pages, onPage }: {
  page: number;
  pages: number;
  onPage: (page: number) => void;
}) {
  const english = useLocale() === 'en';
  if (pages < 2) return null;
  return (
    <nav className="pl-page-controls" aria-label={english ? 'Pagination' : '分页'}>
      <button type="button" className="lobby-button" disabled={page === 0} onClick={() => onPage(page - 1)}>
        {english ? 'Previous' : '上一页'}
      </button>
      <span aria-live="polite" className="font-num">{page + 1} / {pages}</span>
      <button type="button" className="lobby-button" disabled={page >= pages - 1} onClick={() => onPage(page + 1)}>
        {english ? 'Next' : '下一页'}
      </button>
    </nav>
  );
}
