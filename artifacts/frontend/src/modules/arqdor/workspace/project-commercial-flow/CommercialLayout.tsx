import React, { useState } from "react";

const key = "arqdor:studio:largeText";
const Reading = React.createContext({ large: false, toggle: () => {} });

export function ReadingToggle() {
  const { large, toggle } = React.useContext(Reading);
  return <button type="button" aria-pressed={large} onClick={toggle} className="aq-reading-toggle">Texto maior</button>;
}

export function CommercialLayout({className, children}: React.PropsWithChildren<{className:string}>) {
  const [large, setLarge] = useState(() => {
    try { return localStorage.getItem(key) === "1"; } catch { return false; }
  });
  function toggle() {
    setLarge(!large);
    try { localStorage.setItem(key, large ? "0" : "1"); } catch { /* leitura temporária */ }
  }
  return <Reading.Provider value={{large,toggle}}>
    <div className={"aq-commercial " + className} data-large={large}>
      <style>{`
@media screen {
  .aq-commercial {--aq-reading:16px; font-size:var(--aq-reading); overflow-wrap:anywhere}
  .aq-commercial[data-large=true] {--aq-reading:19px}
  .aq-commercial > div:first-of-type {max-width:1680px; margin-inline:auto; padding:clamp(12px,2vw,28px)}
  .aq-commercial.aq-commercial :is(.text-xs,.text-sm,.text-base,button,input,select,textarea,label,td,th) {
    font-size:var(--aq-reading); line-height:1.45
  }
  .aq-commercial h1 {font-size:calc(var(--aq-reading) + 12px); line-height:1.2;white-space:normal}
  .aq-commercial h2 {font-size:calc(var(--aq-reading) + 6px);line-height:1.25}
  .aq-commercial :is(.grid,.flex)>* {min-width:0}
  .aq-commercial :is(button,select,input:not([type=checkbox]):not([type=radio]):not([type=range])) {min-height:44px;max-width:100%}
  .aq-commercial :is(button,input,select,textarea):focus-visible {outline:3px solid #10b981;outline-offset:2px}
  .aq-commercial button.bg-muted.text-white,.aq-commercial button.text-white:hover:not(:disabled),
  .aq-commercial .aq-steps button[aria-current],.aq-commercial .aq-reading-toggle[aria-pressed=true] {background:#065f46;color:white}
  .aq-commercial .aq-steps {display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,205px),1fr));gap:8px}
  .aq-commercial .aq-steps button {padding:10px; border-radius:10px; text-align:center;font-weight:600}
  .aq-commercial .aq-reading-toggle {border:1px solid #78988c}
  .aq-commercial .aq-images {display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,265px),1fr))}
  .aq-commercial .aq-spec-list {container-type:inline-size}
  .aq-commercial .aq-spec-list button {grid-template-columns:1fr}
  @container (min-width:880px) {
    .aq-commercial .aq-spec-list button {grid-template-columns:1.4fr 1fr 1fr 1fr}
  }
  .aq-commercial .aq-spec-list p {white-space:normal}
  .aq-commercial .aq-budget-items {container-type:inline-size}
  .aq-commercial .aq-budget-items table {width:100%;font-variant-numeric:tabular-nums}
  .aq-commercial .aq-budget-items :is(td,th) {padding:10px;text-align:left}
  .aq-commercial .aq-budget-items td:nth-child(n+4):nth-child(-n+8) {text-align:right}
  @container (max-width:1290px) {
    .aq-commercial .aq-budget-items thead {position:absolute;clip-path:inset(50%);height:1px;width:1px;overflow:hidden}
    .aq-commercial .aq-budget-items :is(table,tbody) {display:block}
    .aq-commercial .aq-budget-items tr {display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,185px),1fr));padding:10px;gap:10px;border-bottom:1px solid #78988c66}
    .aq-commercial .aq-budget-items tr td {display:block;padding:0;text-align:left!important}
    .aq-commercial .aq-budget-items td:first-child,.aq-commercial .aq-budget-items td:last-child {grid-column:1/-1}
    .aq-commercial .aq-budget-items td[data-label]::before {content:attr(data-label);display:block;font-weight:600}
    .aq-commercial .aq-budget-items td:last-child>div {flex-wrap:wrap}
  }
  @media(max-width:600px) {
    .aq-commercial :is(section,header,.p-5,.p-6) {padding:12px}
    .aq-commercial h1 {font-size:calc(var(--aq-reading) + 7px)}
  }
}
`}</style>
      {children}
    </div>
  </Reading.Provider>;
}
