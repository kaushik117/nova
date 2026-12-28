/// <reference lib="dom" />
/// <reference lib="dom.iterable" />
// Functions that run INSIDE job-site pages. Each is serialized with toString(), so it must be self-contained.
import type { AuthMode, FieldKind } from '@shared/types';

export interface RawField {
  id: string;
  label: string;
  kind: FieldKind;
  inputType: string;
  options: string[];
  required: boolean;
  value: string;
}

export interface RawScan {
  title: string;
  url: string;
  text: string;
  fields: RawField[];
  action: { id: string; label: string; kind: 'next' | 'submit' } | null;
  login: boolean;
  /** A sign-in or sign-up form Nova understands. Password fields are listed, but never with a value. */
  auth: { mode: AuthMode; maxLength: number } | null;
  captcha: boolean;
  errors: string[];
  inDialog: boolean;
  /** Where a multi-step form is, so two steps that ask the same thing aren't taken for one. */
  step: string;
  /** A sign-in step without a password: an email address, or the code sent to it. */
  entry: boolean;
}

export interface FillItem {
  id: string;
  label: string;
  kind: FieldKind;
  inputType: string;
  options?: string[];
  value: string;
  file?: { name: string; mime: string; base64: string };
}

/** `prefer` picks between a sign-in and a sign-up form when a page shows both. */
export function scanPage(prefer: AuthMode | null): RawScan {
  const clean = (s: string | null | undefined): string => (s ?? '').replace(/\s+/g, ' ').trim();
  const all = (root: Document | ShadowRoot | Element): HTMLElement[] => {
    const out: HTMLElement[] = [];
    for (const el of root.querySelectorAll<HTMLElement>('*')) {
      out.push(el);
      if (el.shadowRoot) out.push(...all(el.shadowRoot));
    }
    return out;
  };
  const visible = (el: Element): boolean => {
    const r = el.getBoundingClientRect();
    const s = getComputedStyle(el);
    return r.width > 1 && r.height > 1 && s.visibility !== 'hidden' && s.display !== 'none' && Number(s.opacity) > 0.01 && r.right > 0 && r.left < 5000;
  };
  const everything = all(document);
  for (const el of everything) {
    el.removeAttribute('data-nova-id');
    el.removeAttribute('data-nova-opt');
  }
  const CONTROL = 'input, select, textarea, [contenteditable="true"], [role="combobox"], button[aria-haspopup="listbox"]';
  const dialogs = everything.filter((el) => el.matches('[role="dialog"], [aria-modal="true"], dialog[open]') && visible(el));
  const candidates = dialogs.filter((d) => {
    const inside = all(d);
    return /\bapply|application/i.test(clean(d.getAttribute('aria-label')) + clean(d.innerText).slice(0, 200)) || inside.some((e) => e.matches('input[type="file"], select, textarea, input[type="text"], input[type="email"], input[type="tel"]'));
  });
  // Messages and chat boxes can be dialogs too, so prefer one that holds a form or its button.
  const working = candidates.filter((d) => all(d).some((e) => e.matches('input:not([type="hidden"]), select, textarea') || (e.matches('button') && /^(next|review|continue|submit)/i.test(clean(e.innerText)))));
  const dialog = working.find((d) => /^apply (to|for)\b/i.test(clean(d.innerText))) ?? working.at(-1) ?? candidates.at(-1);
  let scope = dialog ? all(dialog) : everything;

  const rootOf = (el: Element): Document | ShadowRoot => el.getRootNode() as Document | ShadowRoot;
  const byIds = (el: Element, attr: string): string =>
    clean((el.getAttribute(attr) ?? '').split(/\s+/).filter(Boolean).map((id) => rootOf(el).querySelector(`#${CSS.escape(id)}`)?.textContent ?? '').join(' '));
  const ownLabel = (el: HTMLElement): string => {
    const forLabel = el.id ? rootOf(el).querySelector<HTMLElement>(`label[for="${CSS.escape(el.id)}"]`) : null;
    const wrap = el.closest('label');
    let wrapText = '';
    if (wrap) {
      const copy = wrap.cloneNode(true) as HTMLElement;
      copy.querySelectorAll('select, textarea, input, [role="listbox"]').forEach((n) => n.remove());
      wrapText = clean(copy.textContent);
    }
    return clean(forLabel?.innerText || forLabel?.textContent) || wrapText || byIds(el, 'aria-labelledby') || clean(el.getAttribute('aria-label'));
  };
  const nearby = (el: Element): string => {
    let node: Element | null = el;
    // The star of a required question can be an element of its own, between the question and its field.
    let mark = '';
    for (let i = 0; i < 4 && node; i++, node = node.parentElement) {
      let prev = node.previousElementSibling;
      while (prev) {
        const t = clean((prev as HTMLElement).innerText);
        if (/^[*:]+$/.test(t)) mark ||= t.includes('*') ? ' *' : '';
        else if (t && t.length < 300) return t + mark;
        prev = prev.previousElementSibling;
      }
    }
    return '';
  };
  const labelOf = (el: HTMLElement): string => ownLabel(el) || nearby(el) || clean(el.getAttribute('placeholder')) || clean(el.getAttribute('name')) || 'Unlabelled field';
  const groupLabel = (el: HTMLElement): string => {
    const group = el.closest<HTMLElement>('[role="radiogroup"], [role="group"], fieldset');
    const legend = group?.querySelector<HTMLElement>('legend');
    return (group && (clean(legend?.innerText) || byIds(group, 'aria-labelledby') || clean(group.getAttribute('aria-label')))) || nearby(el.closest('label')?.parentElement ?? el) || clean(el.getAttribute('name')) || 'Choose one';
  };
  /** One distinct name per radio or checkbox. Some sites label every option with the question itself. */
  const optionNames = (els: HTMLInputElement[]): string[] => {
    const alone = (el: HTMLInputElement): string => {
      let found = '';
      for (let n = el.parentElement; n && !els.some((o) => o !== el && n?.contains(o)); n = n.parentElement) found ||= clean(n.innerText);
      return found;
    };
    const beside = (el: HTMLInputElement): string => clean(el.nextElementSibling?.textContent) || clean(el.nextSibling?.textContent) || clean(el.parentElement?.nextElementSibling?.textContent);
    const ways: ((el: HTMLInputElement) => string)[] = [ownLabel, alone, beside, (el) => clean(el.getAttribute('aria-label')), (el) => byIds(el, 'aria-describedby'), (el) => clean(el.value)];
    for (const way of ways) {
      const names = els.map(way);
      if (names.every(Boolean) && new Set(names).size === names.length) return names;
    }
    return els.map((_, i) => `Option ${i + 1}`);
  };
  /** The question a group asks, when only its options carry it. */
  const sharedLabel = (els: HTMLInputElement[]): string => {
    const names = new Set(els.map(ownLabel));
    return els.length > 1 && names.size === 1 ? [...names][0] : '';
  };
  /** Whether a star follows the question on screen, even if the label itself leaves it out. */
  const starred = (els: HTMLInputElement[], question: string): boolean => {
    let n: HTMLElement | null = els[0].parentElement;
    for (let i = 0; i < 8 && n; i++, n = n.parentElement) {
      const t = clean(n.innerText);
      const at = question ? t.indexOf(question) : -1;
      if (at >= 0 && els.every((e) => n?.contains(e))) return /^\s*\*/.test(t.slice(at + question.length));
    }
    return false;
  };
  const shown = (el: HTMLElement): boolean => {
    if (visible(el)) return true;
    // Styled radios and checkboxes hide the real input behind a visible label.
    const label = (el.id && rootOf(el).querySelector(`label[for="${CSS.escape(el.id)}"]`)) || el.closest('label');
    return !!label && visible(label);
  };

  const text = (b: HTMLElement): string => clean(b.innerText || (b as HTMLInputElement).value || b.getAttribute('aria-label'));
  const isButton = (b: HTMLElement): boolean => b.matches('button, input[type="submit"], [role="button"]') && visible(b) && !(b as HTMLButtonElement).disabled && !!text(b);
  const OTHERS = /google|linkedin|facebook|apple|microsoft|indeed|github|\bsso\b|single sign/i;
  const SIGNUP = /^(create|sign ?up|register|join)\b/i;
  const SIGNIN = /^(sign ?in|log ?in|log ?on)\b/i;
  const ONWARD = /^(continue|next|submit|proceed)\b/i;
  // A one-time code split over single-character boxes is one answer.
  const small = everything.filter((el): el is HTMLInputElement => el instanceof HTMLInputElement && ['text', 'tel', 'number', 'password'].includes(el.type) && !el.disabled && visible(el) && (el.maxLength === 1 || (['tel', 'number'].includes(el.type) && el.getBoundingClientRect().width <= 70)));
  const codeBoxes = small.length >= 4 && small.length <= 8 ? small : [];
  const passwords = everything.filter((el): el is HTMLInputElement => el instanceof HTMLInputElement && el.type === 'password' && !el.disabled && visible(el) && !codeBoxes.includes(el));
  const auths: { mode: AuthMode; els: HTMLElement[]; button: HTMLElement; maxLength: number; applies: boolean }[] = [];
  const homes = new Set<Element>();
  for (const pw of passwords) {
    let home: Element | null = pw.closest('form');
    // Without a <form>, take the smallest box that holds both the password and a button for it.
    if (!home) for (home = pw.parentElement; home && !all(home).some((b) => isButton(b) && [SIGNUP, SIGNIN, ONWARD].some((r) => r.test(text(b)))); ) home = home.parentElement;
    if (!home || homes.has(home)) continue;
    homes.add(home);
    const els = all(home);
    const mine = passwords.filter((p) => els.includes(p));
    const buttons = els.filter((b) => isButton(b) && !OTHERS.test(text(b)));
    const hints = mine.map((p) => p.autocomplete);
    // Asking for the current and a new password means changing one, which is not Nova's to do.
    if (mine.length > 1 && (hints.includes('current-password') || mine.some((p) => /\b(current|old)\b/i.test(labelOf(p))))) continue;
    const up = buttons.find((b) => SIGNUP.test(text(b)));
    const inn = buttons.find((b) => SIGNIN.test(text(b)));
    const mode: AuthMode = mine.length > 1 || hints.includes('new-password') || (up && !inn && !hints.includes('current-password')) ? 'signup' : 'signin';
    const button = (mode === 'signup' ? up : inn) ?? buttons.find((b) => ONWARD.test(text(b)));
    const limits = mine.map((p) => p.maxLength).filter((m) => m > 0);
    const applies = els.some((e) => e.matches('input[type="file"]'));
    if (button) auths.push({ mode, els, button, maxLength: limits.length ? Math.min(...limits) : 0, applies });
  }
  const auth = auths.find((a) => a.mode === prefer) ?? auths[0] ?? null;
  if (auth) scope = auth.els;

  // Styled dropdowns keep the search box empty and show the choice beside it.
  const picked = (el: HTMLElement): string =>
    [...(el.closest('[class*="control"]')?.querySelectorAll<HTMLElement>('[class*="single-value"], [class*="singleValue"], [class*="multi-value__label"], [class*="multiValueLabel"]') ?? [])].map((x) => clean(x.innerText)).filter(Boolean).join(' | ');
  const fields: RawField[] = [];
  const doneGroups = new Set<string>();
  let n = 0;
  const uploader = scope.some((x) => x.matches('input[type="file"]')) ? undefined : scope.find((b) => isButton(b) && /^upload (a |your |new )*(resume|résumé|cv)\b/i.test(text(b)));
  const login = passwords.length > 0;
  let lastControl: HTMLElement | null = null;
  const star = (s: string): boolean => /\*\s*$|\*\s|\(required\)|\brequired$/i.test(s);
  const strip = (s: string): string => clean(s.replace(/\*/g, '').replace(/\(?\brequired\)?\s*$/i, ''));
  const add = (els: HTMLElement[], f: Omit<RawField, 'id' | 'label'> & { label: string }): void => {
    const id = `f${n++}`;
    els.forEach((e, i) => {
      e.setAttribute('data-nova-id', id);
      if (els.length > 1) e.setAttribute('data-nova-opt', String(i));
    });
    fields.push({ ...f, id, required: f.required || star(f.label), label: strip(f.label).slice(0, 400) });
    lastControl = els[els.length - 1];
  };

  for (const el of scope) {
    if (el === uploader) {
      add([el], { label: 'Resume', kind: 'file', inputType: 'upload', options: [], required: true, value: '' });
      continue;
    }
    if (!el.matches(CONTROL) || (el as HTMLInputElement).disabled) continue;
    const required = (el as HTMLInputElement).required || el.getAttribute('aria-required') === 'true';
    if (el instanceof HTMLSelectElement) {
      if (!visible(el)) continue;
      const opts = [...el.options].filter((o) => o.value !== '' && !o.disabled && clean(o.text));
      const cur = el.selectedOptions[0];
      add([el], { label: labelOf(el), kind: 'choice', inputType: 'select', options: opts.map((o) => clean(o.text)), required, value: cur && cur.value !== '' && opts.includes(cur) ? clean(cur.text) : '' });
      continue;
    }
    if (el instanceof HTMLInputElement) {
      if (codeBoxes.includes(el)) {
        if (el === codeBoxes[0]) add(codeBoxes, { label: `One-time code (${codeBoxes.length} characters)`, kind: 'text', inputType: 'otp', options: [], required: true, value: '' });
        continue;
      }
      const type = el.type.toLowerCase();
      if (type === 'password') {
        if (auth && visible(el)) add([el], { label: labelOf(el), kind: 'text', inputType: 'password', options: [], required: auth.mode === 'signin' || !auth.applies || required, value: '' });
        continue;
      }
      if (['hidden', 'submit', 'button', 'image', 'reset', 'search', 'range', 'color'].includes(type)) continue;
      if (type === 'radio' || type === 'checkbox') {
        const key = `${type}:${el.name}`;
        if (el.name && doneGroups.has(key)) continue;
        const same = el.name ? scope.filter((x): x is HTMLInputElement => x instanceof HTMLInputElement && x.type === type && x.name === el.name && !x.disabled) : [el];
        if (el.name) doneGroups.add(key);
        if (!same.some(shown)) continue;
        if (type === 'checkbox' && same.length === 1) {
          add([el], { label: labelOf(el), kind: 'check', inputType: type, options: ['Yes', 'No'], required, value: el.checked ? 'Yes' : required ? '' : 'No' });
        } else {
          const names = optionNames(same);
          const question = sharedLabel(same) || groupLabel(el);
          const FILE = /\.(pdf|docx?|rtf)\b/i;
          const stored = FILE.test(groupLabel(el)) || names.some((x) => FILE.test(x));
          // Resumes kept from earlier applications. Nova uploads the approved one instead when it can.
          if (stored && (uploader || scope.some((x) => x.matches('input[type="file"]')))) continue;
          add(same, {
            label: stored ? 'Resume on file' : question,
            kind: type === 'radio' ? 'choice' : 'multi',
            inputType: type,
            options: names,
            required: same.some((x) => x.required || x.getAttribute('aria-required') === 'true') || starred(same, question) || el.closest('[aria-required="true"]') !== null,
            value: names.filter((_, i) => same[i].checked).join(' | '),
          });
        }
        continue;
      }
      if (type === 'file') {
        const near = [ownLabel(el), nearby(el), clean(el.name), clean(el.id)].join(' ');
        const label = /cover/i.test(ownLabel(el)) ? 'Cover letter' : /resume|résumé|\bcv\b/i.test(ownLabel(el)) ? 'Resume' : /cover/i.test(near) ? 'Cover letter' : /resume|résumé|\bcv\b/i.test(near) ? 'Resume' : labelOf(el);
        add([el], { label, kind: 'file', inputType: clean(el.accept), options: [], required: required || star(near), value: el.files?.[0]?.name ?? '' });
        continue;
      }
      if (/^search\b/i.test(el.placeholder || labelOf(el))) continue;
      const combo = el.getAttribute('role') === 'combobox' || el.getAttribute('aria-autocomplete') === 'list';
      // Once something is chosen, styled dropdowns make the input itself see-through.
      const box = combo ? el.closest('[class*="control"]') : null;
      if (!(visible(el) || (box && visible(box))) || (el.readOnly && !combo)) continue;
      add([el], { label: labelOf(el), kind: 'text', inputType: combo ? 'combobox' : type, options: [], required, value: clean(el.value) || (combo ? picked(el) : '') });
      continue;
    }
    if (!visible(el)) continue;
    if (el instanceof HTMLTextAreaElement) {
      if (/captcha/i.test(el.name)) continue;
      add([el], { label: labelOf(el), kind: 'long', inputType: 'textarea', options: [], required, value: el.value.trim() });
    } else if (el.isContentEditable) {
      add([el], { label: labelOf(el), kind: 'long', inputType: 'editable', options: [], required, value: clean(el.innerText) });
    } else if (!el.querySelector('input')) {
      const now = clean(el.innerText);
      const label = byIds(el, 'aria-labelledby').replace(now, '') || clean(el.getAttribute('aria-label')).replace(now, '') || nearby(el);
      add([el], { label, kind: 'text', inputType: 'listbox', options: [], required, value: /^(select|choose|please)/i.test(now) ? '' : now });
    }
  }

  const NEXT = /^(next|continue|proceed|review|verify|save (and|&) (continue|next)|go to next)\b/i;
  const SUBMIT = /^(submit|send (my )?application|send$|finish|complete application|apply$|apply now|apply for)/i;
  const SKIP = /back|previous|cancel|close|dismiss|discard|sign in|log ?in|save for later|draft|cookie|accept|decline|linkedin|indeed|google|upload|attach|remove|search|subscribe/i;
  const buttons = scope.filter((b) => isButton(b) && !b.hasAttribute('data-nova-id'));
  const form = (lastControl as HTMLElement | null)?.closest('form');
  const inForm = form ? buttons.filter((b) => form.contains(b)) : [];
  const pick = (list: HTMLElement[]): RawScan['action'] & { el?: HTMLElement } | null => {
    const next = list.find((b) => NEXT.test(text(b)));
    if (next) return { id: 'action', label: text(next), kind: 'next', el: next };
    const submit = list.find((b) => SUBMIT.test(text(b)) && !/linkedin|indeed|google/i.test(text(b))) ?? list.find((b) => (b as HTMLButtonElement).type === 'submit' && b.closest('form') && !SKIP.test(text(b)));
    return submit ? { id: 'action', label: text(submit), kind: 'submit', el: submit } : null;
  };
  // A sign-up that is also the application itself (it takes a resume) ends in a real submit button.
  const ENTRY = /e-?mail|phone|mobile|user ?(name|id)|\botp\b|one-time|passcode|verification code|\bcode\b/i;
  const entryButton =
    !auth && fields.length > 0 && fields.length <= 3 && fields.every((f) => f.kind === 'check' || (f.kind === 'text' && ENTRY.test(f.label))) && fields.some((f) => f.kind === 'text')
      ? [...inForm, ...buttons].find((b) => /^(next|continue|proceed|submit|sign ?in|log ?in|verify|confirm|validate|(get|send|request|submit|verify)( me)?( an?| the| my)? (otp|code|link|e-?mail|verification code))\b/i.test(text(b)) && !OTHERS.test(text(b)) && !/resend/i.test(text(b)))
      : undefined;
  // Asking for contact details alone can also be the first page of an application, so look for signs of signing in.
  const entry = !!entryButton && (fields.some((f) => f.inputType === 'otp' || /\botp\b|one-time|passcode|\bcode\b/i.test(f.label)) || /\b(sign(ing)? ?in|log ?in|candidate login|sign ?up)\b/i.test(clean((dialog ?? form ?? document.body).innerText).slice(0, 600)));
  const chosen = entry && entryButton ? { id: 'action', label: text(entryButton), kind: 'next' as const, el: entryButton } : auth && !auth.applies ? { id: 'action', label: text(auth.button), kind: 'next' as const, el: auth.button } : fields.length || dialog ? (pick(inForm) ?? pick(buttons)) : null;
  chosen?.el?.setAttribute('data-nova-id', 'action');

  // Headings and errors often sit just outside a sign-in form.
  const around = auth ? everything : scope;
  const headings = around.filter((el) => /^H[1-3]$/.test(el.tagName) && visible(el) && clean(el.innerText));
  // “Apply to Acme” heads every step; the next heading says which step this is.
  const heading = dialog && headings.length > 1 && /^apply (to|for)\b/i.test(clean(headings[0].innerText)) ? headings[1] : headings[0];
  const bar = scope.find((el) => el.matches('[role="progressbar"], progress'));
  const count = dialog || fields.length ? (/\b(?:step|page)?\s*\d+\s*(?:\/|of)\s*\d+\s*(?:pages?|steps?)?\b/i.exec(clean((dialog ?? document.querySelector('form') ?? document.body).innerText).slice(0, 400))?.[0] ?? '') : '';
  const errors = around
    .filter((el) => el.matches('[role="alert"], .error, .error-message, .field-error, [class*="error-text"], [class*="inline-feedback"]') && visible(el))
    .map((el) => clean(el.innerText))
    .filter((t) => t && t.length < 200);
  const captcha = everything.some((el) => el instanceof HTMLIFrameElement && /recaptcha|hcaptcha|turnstile|arkoselabs|funcaptcha/i.test(el.src) && el.getBoundingClientRect().width >= 200 && el.getBoundingClientRect().height >= 60 && visible(el));
  return {
    title: clean(heading?.innerText) || clean(document.title),
    url: location.href,
    text: (((dialog as HTMLElement | undefined) ?? document.querySelector('main') ?? document.body)?.innerText ?? '').trim().slice(0, 18000),
    fields,
    action: chosen ? { id: chosen.id, label: chosen.label, kind: chosen.kind } : null,
    login,
    auth: auth && { mode: auth.mode, maxLength: auth.maxLength },
    captcha,
    errors: [...new Set(errors)].slice(0, 5),
    inDialog: !!dialog,
    entry,
    step: [bar?.getAttribute('aria-valuenow') ?? (bar as HTMLProgressElement | undefined)?.value ?? '', count, clean(heading?.innerText)].join('|'),
  };
}

export async function fillPage(items: FillItem[]): Promise<{ id: string; label: string; reason: string }[]> {
  const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
  const norm = (s: string | null | undefined): string => (s ?? '').replace(/\s+/g, ' ').trim().toLowerCase();
  const all = (root: Document | ShadowRoot): HTMLElement[] => {
    const out: HTMLElement[] = [];
    for (const el of root.querySelectorAll<HTMLElement>('*')) {
      out.push(el);
      if (el.shadowRoot) out.push(...all(el.shadowRoot));
    }
    return out;
  };
  const find = (id: string): HTMLElement[] => all(document).filter((el) => el.getAttribute('data-nova-id') === id);
  const fire = (el: HTMLElement, ...types: string[]): void => types.forEach((t) => el.dispatchEvent(new Event(t, { bubbles: true, composed: true })));
  const setNative = (el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement, value: string): void => {
    // Frameworks such as React track the value property, so go through the prototype's setter.
    const proto = el instanceof HTMLInputElement ? HTMLInputElement.prototype : el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLSelectElement.prototype;
    Object.getOwnPropertyDescriptor(proto, 'value')?.set?.call(el, value);
  };
  const failed: { id: string; label: string; reason: string }[] = [];
  for (const item of items) {
    const els = find(item.id);
    const el = els[0];
    const fail = (reason: string): void => void failed.push({ id: item.id, label: item.label, reason });
    if (!el) {
      fail('the field is no longer on the page');
      continue;
    }
    try {
      if (item.kind === 'file') {
        if (!item.file) continue;
        const upload = item.inputType === 'upload';
        let input = el as HTMLInputElement;
        if (upload) {
          // The file input only exists once its button is pressed. Catch it before Windows' file picker opens.
          let caught: HTMLInputElement | undefined;
          const click = HTMLInputElement.prototype.click;
          const stop = (e: Event): void => {
            const t = e.composedPath()[0];
            if (t instanceof HTMLInputElement && t.type === 'file') {
              caught = t;
              e.preventDefault();
            }
          };
          HTMLInputElement.prototype.click = function (this: HTMLInputElement) {
            if (this.type === 'file') caught = this;
            else click.call(this);
          };
          document.addEventListener('click', stop, true);
          el.click();
          for (let i = 0; i < 10 && !caught; i++) {
            await wait(150);
            caught ??= all(document).find((x): x is HTMLInputElement => x instanceof HTMLInputElement && x.type === 'file');
          }
          HTMLInputElement.prototype.click = click;
          document.removeEventListener('click', stop, true);
          if (!caught) {
            fail('its upload button did not work');
            continue;
          }
          input = caught;
        }
        const bytes = Uint8Array.from(atob(item.file.base64), (c) => c.charCodeAt(0));
        const dt = new DataTransfer();
        dt.items.add(new File([bytes], item.file.name, { type: item.file.mime }));
        input.files = dt.files;
        fire(input, 'input', 'change');
        await wait(600);
        // Where the site keeps several resumes, make sure the approved one is the one selected.
        const name = item.file.name.toLowerCase();
        const radios = (): HTMLInputElement[] => all(document).filter((x): x is HTMLInputElement => x instanceof HTMLInputElement && x.type === 'radio');
        const row = (r: HTMLInputElement): string => {
          let n: HTMLElement | null = r;
          for (let i = 0; i < 6 && n; i++, n = n.parentElement) if (/\.(pdf|docx?|rtf)\b/i.test(n.innerText ?? '')) return n.querySelectorAll('input[type="radio"]').length > 1 ? '' : n.innerText.toLowerCase();
          return '';
        };
        if (upload || radios().some((r) => row(r))) {
          let mine: HTMLInputElement | undefined;
          let seen = false;
          for (let i = 0; i < 40 && !mine && !(seen && i > 12); i++) {
            await wait(250);
            mine = radios().find((r) => row(r).includes(name));
            seen = all(document).some((x) => !x.children.length && (x.textContent ?? '').toLowerCase().includes(name));
          }
          if (mine && !mine.checked) {
            mine.click();
            await wait(300);
          }
          const others = radios().some((r) => r.checked && row(r) && !row(r).includes(name));
          if ((!mine && !seen) || (mine && !mine.checked) || others) fail('the site did not select the uploaded resume');
        }
        continue;
      }
      if (el instanceof HTMLSelectElement) {
        const opt = [...el.options].find((o) => norm(o.text) === norm(item.value));
        if (!opt) fail('that option is not available');
        else {
          setNative(el, opt.value);
          fire(el, 'input', 'change', 'blur');
        }
        continue;
      }
      if (item.inputType === 'radio' || item.inputType === 'checkbox') {
        const boxes = els as HTMLInputElement[];
        // The scan already worked out which option is which; both lists are in page order.
        const labels = item.options?.length === boxes.length && item.kind !== 'check' ? item.options.map(norm) : boxes.map((b) => {
          const l = b.id ? (b.getRootNode() as Document).querySelector<HTMLElement>(`label[for="${CSS.escape(b.id)}"]`) : null;
          return norm(l?.innerText || b.closest('label')?.textContent || b.getAttribute('aria-label') || b.value);
        });
        const want = item.value.split(' | ').map(norm).filter(Boolean);
        boxes.forEach((b, i) => {
          const on = item.kind === 'check' ? want[0] === 'yes' : want.includes(labels[i]);
          if (b.checked !== on && (on || b.type === 'checkbox')) b.click();
        });
        const ok = item.kind === 'check' ? boxes[0].checked === (want[0] === 'yes') : boxes.filter((b) => b.checked).length === want.length;
        if (!ok) fail('the choice did not stick');
        continue;
      }
      if (item.inputType === 'editable') {
        el.focus();
        el.textContent = item.value;
        fire(el, 'input', 'change', 'blur');
        continue;
      }
      if (item.inputType === 'otp') {
        const boxes = els as HTMLInputElement[];
        const chars = item.value.replace(/[\s-]/g, '');
        if (chars.length !== boxes.length) {
          fail(`the site wants ${boxes.length} characters`);
          continue;
        }
        for (const [i, b] of boxes.entries()) {
          b.focus();
          setNative(b, chars[i]);
          fire(b, 'input', 'change');
          await wait(60);
        }
        continue;
      }
      const input = el as HTMLInputElement;
      if (input.value === item.value) continue;
      input.focus();
      setNative(input, item.value);
      fire(input, 'input', 'change');
      fire(input, 'blur');
      await wait(40);
      if (norm(input.value) !== norm(item.value) && input.value.replace(/\D/g, '') !== item.value.replace(/\D/g, '')) fail('the site changed or refused the value');
      else if (item.value && !input.checkValidity()) fail(input.validationMessage || 'the site says the value is not valid');
    } catch (error) {
      fail(String((error as Error)?.message ?? error));
    }
  }
  return failed;
}

/**
 * Works a styled dropdown or suggestion box. With `want` null it only opens the menu, reads the
 * options and closes it again. Otherwise it picks each value in `want` and checks that it stuck.
 */
export async function comboPage(id: string, want: string[] | null): Promise<{ options: string[]; multi: boolean; failed: string }> {
  const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
  const clean = (s: string | null | undefined): string => (s ?? '').replace(/\s+/g, ' ').trim();
  const norm = (s: string): string => clean(s).toLowerCase();
  const all = (root: Document | ShadowRoot): HTMLElement[] => [...root.querySelectorAll<HTMLElement>('*')].flatMap((el) => [el, ...(el.shadowRoot ? all(el.shadowRoot) : [])]);
  const el = all(document).find((x) => x.getAttribute('data-nova-id') === id);
  if (!el) return { options: [], multi: false, failed: 'the field is no longer on the page' };
  const input = el instanceof HTMLInputElement ? el : null;
  const box = (input && el.closest<HTMLElement>('[class*="control"]')) || el;
  const options = (): HTMLElement[] => all(document).filter((o) => o.matches('[role="option"], [role="listbox"] li') && o.getBoundingClientRect().height > 0 && !clean(o.innerText).match(/^(no options|no results|loading)/i));
  // Sites open menus on different parts of a click, so send all of it.
  const press = (target: HTMLElement): void => {
    for (const t of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click']) target.dispatchEvent(new MouseEvent(t, { bubbles: true, cancelable: true, composed: true, button: 0 }));
  };
  const poll = async (tries: number): Promise<HTMLElement[]> => {
    for (let i = 0; i < tries; i++) {
      await wait(100);
      const found = options();
      if (found.length) return found;
    }
    return [];
  };
  const open = async (): Promise<HTMLElement[]> => {
    if (el.getAttribute('aria-expanded') === 'true' && options().length) return options();
    el.focus();
    press(box);
    return poll(6);
  };
  const close = async (): Promise<void> => {
    if (options().length) press(box);
    el.dispatchEvent(new FocusEvent('focusout', { bubbles: true, composed: true }));
    el.blur();
    await wait(100);
  };
  const type = (text: string): void => {
    if (!input) return;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(input, text);
    input.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
  };
  const values = (): string[] => [...box.querySelectorAll<HTMLElement>('[class*="single-value"], [class*="singleValue"], [class*="multi-value__label"], [class*="multiValueLabel"]')].map((x) => norm(x.innerText));
  // Some show only a picture, such as a flag, for the choice.
  const picture = (): string => [...box.querySelectorAll<HTMLElement>('[class*="single-value"], [class*="singleValue"]')].filter((x) => !clean(x.innerText)).map((x) => x.innerHTML).join();
  const shows = (v: string): boolean => values().includes(v) || norm(input ? input.value : el.innerText) === v;
  el.scrollIntoView({ block: 'center' });

  if (!want) {
    const before = options().length;
    const found = before ? [] : await open();
    const texts = [...new Set(found.map((o) => clean(o.innerText)).filter(Boolean))].slice(0, 300);
    const multi = !!box.querySelector('[class*="is-multi"], [class*="isMulti"]') || !!all(document).find((x) => x.matches('[role="listbox"][aria-multiselectable="true"]') && x.getBoundingClientRect().height > 0);
    if (!before) await close();
    return { options: texts, multi, failed: '' };
  }
  for (const raw of want) {
    const v = norm(raw);
    if (shows(v)) continue;
    const match = (list: HTMLElement[], loose: boolean): HTMLElement | undefined => {
      const exact = list.find((o) => norm(o.innerText) === v);
      if (exact || !loose) return exact;
      // “India” may be listed as “India +91”, but only take it when nothing else fits as well.
      const near = list.filter((o) => norm(o.innerText).startsWith(v) && !/[a-z0-9]/i.test(norm(o.innerText)[v.length] ?? ''));
      return near.length === 1 ? near[0] : undefined;
    };
    let hit = match(await open(), true);
    if (!hit && input) {
      type(raw);
      for (let i = 0; i < 14 && !hit; i++) {
        await wait(250);
        hit = match(options(), i > 3);
      }
    }
    if (!hit) {
      if (input) type('');
      await close();
      return { options: [], multi: false, failed: `“${raw}” is not one of its options` };
    }
    const chosen = norm(hit.innerText);
    const drawn = picture();
    hit.scrollIntoView({ block: 'nearest' });
    hit.click();
    await wait(200);
    // Some lists choose on mouse down instead of on click.
    if (!shows(chosen) && hit.isConnected && hit.getBoundingClientRect().height > 0) {
      press(hit);
      await wait(200);
    }
    const ok = (!!picture() && picture() !== drawn) || shows(chosen) || shows(v) || values().some((x) => x && (chosen.startsWith(x) || chosen.endsWith(` ${x}`))) || (!!input && !!input.value && chosen.startsWith(norm(input.value)));
    if (!ok) {
      await close();
      return { options: [], multi: false, failed: 'the choice did not stick' };
    }
  }
  await close();
  // Never send a choice the user didn't approve, such as one left over from an earlier try.
  const extra = want.length > 1 || box.querySelector('[class*="multi-value__label"], [class*="multiValueLabel"]') ? values().find((x) => !want.some((w) => norm(w) === x || norm(w).startsWith(x) || x.startsWith(norm(w)))) : undefined;
  return { options: [], multi: false, failed: extra ? `“${extra}” is also selected; remove it` : '' };
}

/** Presses the approved button, but only if it still says what the user approved. */
export function pressAction(expected: string): boolean {
  const all = (root: Document | ShadowRoot): HTMLElement[] => [...root.querySelectorAll<HTMLElement>('*')].flatMap((el) => [el, ...(el.shadowRoot ? all(el.shadowRoot) : [])]);
  const el = all(document).find((x) => x.getAttribute('data-nova-id') === 'action');
  const text = (el?.innerText || (el as HTMLInputElement | undefined)?.value || el?.getAttribute('aria-label') || '').replace(/\s+/g, ' ').trim();
  if (!el || text !== expected || (el as HTMLButtonElement).disabled) return false;
  el.scrollIntoView({ block: 'center' });
  el.click();
  return true;
}

/** Finds the button or link that opens an application form, and presses it. Never presses anything inside a form. */
export function pressApply(): { label: string; href: string } | null {
  const all = (root: Document | ShadowRoot): HTMLElement[] => [...root.querySelectorAll<HTMLElement>('*')].flatMap((el) => [el, ...(el.shadowRoot ? all(el.shadowRoot) : [])]);
  const text = (el: HTMLElement): string => (el.innerText || el.getAttribute('aria-label') || '').replace(/\s+/g, ' ').trim();
  const hits = all(document).filter((el) => {
    const r = el.getBoundingClientRect();
    return el.matches('a, button, [role="button"]') && r.width > 1 && r.height > 1 && !el.closest('form') && !(el as HTMLButtonElement).disabled;
  });
  const el =
    hits.find((h) => /^easy apply\b/i.test(text(h))) ??
    hits.find((h) => /^(apply|apply now|apply here|apply for this (job|position|role)|start (your )?application|apply on company (web)?site|i.m interested)$/i.test(text(h))) ??
    hits.find((h) => /^(sign ?in|log ?in|register|sign ?up|create (an )?account)( (or|\/) (sign ?up|register))? (to|and|&) apply( now)?$/i.test(text(h))) ??
    hits.find((h) => /^(continue applying|continue (to |your )?application|resume application|apply manually)\b/i.test(text(h)));
  if (!el) return null;
  const out = { label: text(el), href: (el as HTMLAnchorElement).href ?? '' };
  el.scrollIntoView({ block: 'center' });
  el.click();
  return out;
}

/** Moves between a site's sign-in and sign-up pages. Only follows the link; it never submits the form. */
export function pressSwitch(to: AuthMode): boolean {
  const all = (root: Document | ShadowRoot): HTMLElement[] => [...root.querySelectorAll<HTMLElement>('*')].flatMap((el) => [el, ...(el.shadowRoot ? all(el.shadowRoot) : [])]);
  const text = (el: HTMLElement): string => (el.innerText || el.getAttribute('aria-label') || '').replace(/\s+/g, ' ').trim();
  const want = to === 'signup' ? /^(create( an?| your| my)?( new)? (account|profile)|sign ?up|register|join)( now| here| today)?$/i : /^(sign ?in|log ?in)( now| here| instead)?$/i;
  const el = all(document).find((x) => x.matches('a, button, [role="button"], [role="tab"]') && x.getClientRects().length > 0 && x.getAttribute('data-nova-id') !== 'action' && want.test(text(x)));
  el?.click();
  return !!el;
}

export function readPosting(): { url: string; title: string; text: string; apply: 'easy' | 'external' | 'none'; applied: boolean } {
  const text = (document.querySelector<HTMLElement>('main') ?? document.body).innerText.trim();
  const labels = [...document.querySelectorAll<HTMLElement>('a, button')].filter((b) => b.getClientRects().length).map((b) => (b.innerText || b.getAttribute('aria-label') || '').trim());
  return {
    url: location.href,
    title: document.title,
    text: text.slice(0, 16000),
    apply: labels.some((l) => /^easy apply\b/i.test(l)) ? 'easy' : labels.some((l) => /^apply\b/i.test(l)) ? 'external' : 'none',
    applied: /\bapplied \d+ \w+ ago|application submitted|you applied (on|\d)/i.test(text.slice(0, 3000)),
  };
}

export async function collectPostings(): Promise<{ id: string; text: string }[]> {
  const found = new Map<string, string>();
  const collect = (): void => {
    for (const el of document.querySelectorAll<HTMLElement>('a[href*="/jobs/view/"], [data-occludable-job-id], [data-job-id]')) {
      const id = el.getAttribute('data-occludable-job-id') || el.getAttribute('data-job-id') || /\/jobs\/view\/(?:[^/?#]*-)?(\d{6,})/.exec((el as HTMLAnchorElement).href ?? '')?.[1];
      if (!id || !/^\d{6,}$/.test(id)) continue;
      const text = (el.closest('li') ?? el).innerText?.replace(/\s+/g, ' ').trim() ?? '';
      if (text.length > (found.get(id)?.length ?? -1)) found.set(id, text.slice(0, 300));
    }
  };
  for (let i = 0; i < 6; i++) {
    collect();
    const cards = document.querySelectorAll('[data-occludable-job-id], [data-job-id], a[href*="/jobs/view/"]');
    cards[cards.length - 1]?.scrollIntoView({ block: 'end' });
    await new Promise((r) => setTimeout(r, 500));
  }
  collect();
  return [...found].map(([id, text]) => ({ id, text }));
}
