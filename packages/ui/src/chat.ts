// SPDX-License-Identifier: Apache-2.0
import './style.css';
import type { ChatLine, Settings } from '@xlogo-next/host-api';
import { createTranslator, type LanguageCode, loadLanguage, loadUiStrings, type Translator } from '@xlogo-next/locales';
import { applyLanguage, applyTexts } from './i18n';
import { placeIcons } from './icons';

/**
 * The chat window of `chattcp` (6.19): the messages sent and received in
 * this session, newest last. It opens on demand (12.3), and its words follow
 * the active language and its colours the theme. Messages read in their own
 * direction, whatever the interface's.
 */

async function translatorFor(code: LanguageCode): Promise<Translator> {
  const [language, strings] = await Promise.all([loadLanguage(code), loadUiStrings(code)]);
  return createTranslator(code, strings, language.names);
}

async function start(): Promise<void> {
  const host = window.xlogoHost;
  const startup = await host.startup();
  let settings: Settings = startup.settings;
  let language: LanguageCode = startup.language;
  let t = await translatorFor(language);
  document.body.className = 'chat';
  document.body.innerHTML = `
    <header class="panel-header"><span data-icon="chat"></span><h1 data-text="chat.title"></h1></header>
    <p class="empty-note chat-empty" data-text="chat.empty"></p>
    <ol class="chat-lines" aria-live="polite"></ol>`;
  placeIcons(document.body);
  const list = document.querySelector<HTMLOListElement>('.chat-lines')!;
  const empty = document.querySelector<HTMLElement>('.chat-empty')!;
  const lines: ChatLine[] = [];

  const label = (line: ChatLine): string => t(line.direction === 'sent' ? 'chat.sent' : 'chat.received', { computer: line.computer });
  const render = (line: ChatLine): HTMLLIElement => {
    const item = document.createElement('li');
    item.className = `chat-line ${line.direction}`;
    const who = document.createElement('span');
    who.className = 'chat-who';
    who.textContent = label(line);
    const message = document.createElement('span');
    message.className = 'chat-message';
    message.dir = 'auto';
    message.textContent = line.message;
    item.append(who, message);
    return item;
  };
  const add = (line: ChatLine): void => {
    lines.push(line);
    list.append(render(line));
    empty.hidden = true;
    list.lastElementChild?.scrollIntoView({ block: 'end' });
  };
  const showWords = (): void => {
    document.documentElement.dataset.theme = settings.theme;
    applyLanguage(t);
    applyTexts(document, t);
    document.title = `${t('chat.title')} – XLogo-Next`;
    list.replaceChildren(...lines.map(render));
  };
  showWords();
  for (const line of await host.chatLines()) add(line);
  host.onChatLine(add);

  // The layout check (7.1): the main process measures the chat window.
  if (startup.layoutCheck) {
    const { measureLayout } = await import('./layout-check');
    const page = window as unknown as Record<string, unknown>;
    page.xlogoLayoutStep = async (name: string) => {
      await new Promise((resolve) => setTimeout(resolve, 300));
      return measureLayout(name);
    };
    page.xlogoLayoutSteps = ['chat'];
  }

  host.onSettingsChanged((changed) => {
    settings = changed;
    if (changed.language === language) {
      showWords();
      return;
    }
    language = changed.language;
    void translatorFor(language).then((loaded) => {
      t = loaded;
      showWords();
    });
  });
}

void start();
