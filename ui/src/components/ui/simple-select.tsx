import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { cn } from '@/lib/utils';

const EMPTY = '__ecic_empty__';

interface Option {
  value: string;
  label: string;
}

interface SimpleSelectProps {
  value: string;
  onChange: (value: string) => void;
  options: Option[];
  placeholder?: string;
  className?: string;
  ariaLabel?: string;
}

/** 用 Radix 的下拉替换原生 select，避免弹窗内原生菜单错位。 */
export function SimpleSelect({
  value,
  onChange,
  options,
  placeholder,
  className,
  ariaLabel,
}: SimpleSelectProps) {
  return (
    <Select
      value={value || EMPTY}
      onValueChange={(next) => onChange(next === EMPTY ? '' : next)}
    >
      <SelectTrigger aria-label={ariaLabel} className={cn('h-11 w-full rounded-md border border-input bg-background px-3 text-sm outline-none transition-colors focus:border-[#b5ab9b] focus:ring-1 focus:ring-[#a39783]', className)}>
        <SelectValue placeholder={placeholder} />
      </SelectTrigger>
      <SelectContent className="border-[color:var(--panel-line,#dbd4c9)] bg-[#FFFFFF] text-[#3b362e] dark:border-[#39352d] dark:bg-[#1d1b17] dark:text-[#dfdad0]">
        {placeholder && <SelectItem value={EMPTY}>{placeholder}</SelectItem>}
        {options.map((option) => (
          <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
