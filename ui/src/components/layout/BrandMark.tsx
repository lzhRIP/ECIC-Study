export function BrandMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={className} role="img" aria-label="ECIC 学习库">
      <rect width="32" height="32" rx="8.5" className="fill-[#1d1b17] dark:fill-[#f0ece6]" />
      <path d="M6.6 10.4c3.1-1.5 6-1.1 9.4 1v12.4c-3.4-2.1-6.3-2.5-9.4-1z" className="fill-[#FCFAF5] dark:fill-[#1d1b17]" />
      <path d="M25.4 10.4c-3.1-1.5-6-1.1-9.4 1v12.4c3.4-2.1 6.3-2.5 9.4-1z" className="fill-[#FCFAF5]/[0.72] dark:fill-[#1d1b17]/[0.72]" />
      <path d="M16 11.4v12.2" className="stroke-[#1d1b17]/35 dark:stroke-[#FCFAF5]/30" strokeWidth="0.9" />
      <path d="M19.6 9.9v5.2l1.45-1.05L22.5 15.1V9.9z" fill="#B4552D" />
    </svg>
  );
}
