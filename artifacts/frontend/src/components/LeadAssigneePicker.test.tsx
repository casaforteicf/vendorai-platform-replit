import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import {
  LeadAssigneePicker,
  filterAssigneeOptions,
  groupAssigneeOptions,
  type LeadAssigneeOption,
} from "./LeadAssigneePicker";

const options: LeadAssigneeOption[] = [
  { value: "__auto__", label: "Distribuir automaticamente", group: "Distribuição" },
  { value: "__partner__:p1", label: "Krafht Representações", hint: "Empresa parceira", group: "Empresas parceiras", keywords: "KRF-001 representante_comercial" },
  { value: "user-1", label: "Edinara Krasnievicz", hint: "Recebe leads automáticos", group: "Recebem leads automáticos", keywords: "edi@exemplo.com.br" },
  { value: "user-2", label: "Jamil", hint: "Inativo", group: "Inativos (não podem receber)", disabled: true },
];

describe("filtro de responsáveis", () => {
  it("busca ignorando acentos e maiúsculas", () => {
    expect(filterAssigneeOptions(options, "edinara").map((item) => item.value)).toEqual(["user-1"]);
    expect(filterAssigneeOptions(options, "EDINARA").map((item) => item.value)).toEqual(["user-1"]);
    expect(filterAssigneeOptions(options, "krasnievicz").map((item) => item.value)).toEqual(["user-1"]);
  });

  it("busca empresa parceira pelo nome e pelo código do tenant", () => {
    expect(filterAssigneeOptions(options, "krafht").map((item) => item.value)).toEqual(["__partner__:p1"]);
    expect(filterAssigneeOptions(options, "krf-001").map((item) => item.value)).toEqual(["__partner__:p1"]);
  });

  it("combina termos digitados", () => {
    expect(filterAssigneeOptions(options, "empresa parceira").map((item) => item.value)).toEqual(["__partner__:p1"]);
  });

  it("mantém a ordem dos grupos e ignora grupos vazios", () => {
    const groups = groupAssigneeOptions(filterAssigneeOptions(options, ""));
    expect(groups.map((entry) => entry.group)).toEqual([
      "Distribuição",
      "Empresas parceiras",
      "Recebem leads automáticos",
      "Inativos (não podem receber)",
    ]);
    expect(groupAssigneeOptions(filterAssigneeOptions(options, "edinara")).map((entry) => entry.group))
      .toEqual(["Recebem leads automáticos"]);
  });
});

describe("seletor de responsável", () => {
  beforeAll(() => {
    class ResizeObserverStub {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
    // Radix Popover (Popper) precisa do ResizeObserver no jsdom.
    vi.stubGlobal("ResizeObserver", ResizeObserverStub);
    HTMLElement.prototype.scrollIntoView = vi.fn();
  });
  afterAll(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("permite buscar e escolher uma empresa parceira", () => {
    const onChange = vi.fn();
    render(
      <LeadAssigneePicker
        value="__auto__"
        onChange={onChange}
        options={options}
        placeholder="Buscar pessoa ou empresa parceira"
        emptyLabel="Nenhum responsável encontrado"
      />,
    );

    fireEvent.click(screen.getByRole("combobox", { name: "Responsável pelo lead" }));
    fireEvent.change(screen.getByPlaceholderText("Buscar pessoa ou empresa parceira..."), {
      target: { value: "krafht" },
    });

    expect(screen.queryByText("Edinara Krasnievicz")).toBeNull();
    fireEvent.click(screen.getByText("Krafht Representações"));
    expect(onChange).toHaveBeenCalledWith("__partner__:p1");
  });

  it("não deixa escolher responsável inativo", () => {
    const onChange = vi.fn();
    render(
      <LeadAssigneePicker
        value="__auto__"
        onChange={onChange}
        options={options}
        placeholder="Buscar"
        emptyLabel="Nenhum responsável encontrado"
      />,
    );

    fireEvent.click(screen.getByRole("combobox", { name: "Responsável pelo lead" }));
    fireEvent.click(screen.getByText("Jamil"));
    expect(onChange).not.toHaveBeenCalled();
  });
});
