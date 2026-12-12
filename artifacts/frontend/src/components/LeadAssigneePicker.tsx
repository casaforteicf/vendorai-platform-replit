import { useMemo, useState } from "react";
import { Check, ChevronsUpDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";

export type LeadAssigneeOption = {
  /** Valor gravado no formulário (`__auto__`, id de usuário, `__representative__:id`, `__partner__:id`). */
  value: string;
  label: string;
  hint?: string;
  group: string;
  disabled?: boolean;
  /** Texto extra para a busca (código da empresa, e-mail, tipo de vínculo...). */
  keywords?: string;
};

export function normalizeAssigneeSearch(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

export function filterAssigneeOptions(
  options: LeadAssigneeOption[],
  search: string,
): LeadAssigneeOption[] {
  const needle = normalizeAssigneeSearch(search);
  if (!needle) return options;
  return options.filter((option) => {
    const haystack = normalizeAssigneeSearch(
      `${option.label} ${option.hint ?? ""} ${option.group} ${option.keywords ?? ""}`,
    );
    return needle.split(/\s+/).every((term) => haystack.includes(term));
  });
}

export function groupAssigneeOptions(options: LeadAssigneeOption[]): Array<{ group: string; options: LeadAssigneeOption[] }> {
  const groups: Array<{ group: string; options: LeadAssigneeOption[] }> = [];
  for (const option of options) {
    const current = groups.find((entry) => entry.group === option.group);
    if (current) current.options.push(option);
    else groups.push({ group: option.group, options: [option] });
  }
  return groups;
}

type Props = {
  id?: string;
  value: string;
  onChange: (value: string) => void;
  options: LeadAssigneeOption[];
  placeholder: string;
  searchPlaceholder?: string;
  emptyLabel: string;
  disabled?: boolean;
  "aria-invalid"?: boolean;
  "aria-label"?: string;
};

export function LeadAssigneePicker({
  id,
  value,
  onChange,
  options,
  placeholder,
  searchPlaceholder = "Buscar pessoa ou empresa parceira...",
  emptyLabel = "Nenhum responsável encontrado",
  disabled,
  "aria-invalid": ariaInvalid,
  "aria-label": ariaLabel = "Responsável pelo lead",
}: Props) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const selected = options.find((option) => option.value === value);
  const filtered = useMemo(() => filterAssigneeOptions(options, search), [options, search]);
  const groups = useMemo(() => groupAssigneeOptions(filtered), [filtered]);

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) setSearch("");
      }}
    >
      <PopoverTrigger asChild>
        <Button
          id={id}
          type="button"
          variant="outline"
          role="combobox"
          aria-expanded={open}
          aria-label={ariaLabel}
          aria-invalid={ariaInvalid}
          disabled={disabled}
          className="w-full justify-between font-normal"
        >
          <span className={cn("truncate text-left", !selected && "text-muted-foreground")}>
            {selected?.label ?? placeholder}
          </span>
          <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        className="w-[var(--radix-popover-trigger-width)] min-w-[var(--radix-popover-trigger-width)] p-0"
        align="start"
      >
        <Command shouldFilter={false}>
          <CommandInput value={search} onValueChange={setSearch} placeholder={searchPlaceholder} />
          <CommandList className="max-h-[min(22rem,var(--radix-popover-content-available-height))]">
            <CommandEmpty>{emptyLabel}</CommandEmpty>
            {groups.map(({ group, options: groupOptions }) => (
              <CommandGroup
                key={group}
                heading={group}
                className="[&_[cmdk-group-heading]]:text-[11px] [&_[cmdk-group-heading]]:font-semibold [&_[cmdk-group-heading]]:uppercase [&_[cmdk-group-heading]]:tracking-wide"
              >
                {groupOptions.map((option) => (
                  <CommandItem
                    key={option.value}
                    value={option.value}
                    disabled={option.disabled}
                    onSelect={() => {
                      if (option.disabled) return;
                      onChange(option.value);
                      setOpen(false);
                    }}
                  >
                    <Check
                      className={cn(
                        "mr-2 h-4 w-4 shrink-0",
                        option.value === value ? "opacity-100" : "opacity-0",
                      )}
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium">{option.label}</span>
                      {option.hint && (
                        <span className="block truncate text-[11px] font-normal text-muted-foreground">
                          {option.hint}
                        </span>
                      )}
                    </span>
                  </CommandItem>
                ))}
              </CommandGroup>
            ))}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
