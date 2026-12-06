// ==UserScript==
// @name         Twitter Quote Copy
// @namespace    https://instinct.local/
// @version      1.9
// @downloadURL  https://raw.githubusercontent.com/tuta-amb/twitter-quote-copy/main/twitter-quote-copy.user.js
// @updateURL    https://raw.githubusercontent.com/tuta-amb/twitter-quote-copy/main/twitter-quote-copy.user.js
// @description  Adds a quote-copy button to every post's action bar on X/Twitter. Copies the post as a blockquote with author attribution lines and a trailing permalink; on a permalink page it also nests the thread above it.
// @match        https://twitter.com/*
// @match        https://x.com/*
// @grant        GM_setClipboard
// @run-at       document-idle
// ==/UserScript==

(() => {
  "use strict";

  const BTN_ATTR = "data-quote-copy-btn";
  const FLASH_MS = 1200;

  // Smaller glyph than the native 18.75px icons: the quote mark fills its box.
  const ICON_SVG = `<svg viewBox="4 4 16 16" aria-hidden="true" width="14" height="14" fill="currentColor" style="display:block">
<path d="M9.64 6.23c-2.8 1.06-4.64 3.45-4.64 6.19 0 2.11 1.5 3.58 3.36 3.58 1.63 0 2.87-1.23 2.87-2.81 0-1.55-1.08-2.63-2.58-2.63-.27 0-.53.04-.76.1.27-1.3 1.59-2.8 2.88-3.44L9.64 6.23zm8.36 0c-2.8 1.06-4.64 3.45-4.64 6.19 0 2.11 1.5 3.58 3.36 3.58 1.63 0 2.87-1.23 2.87-2.81 0-1.55-1.08-2.63-2.58-2.63-.27 0-.53.04-.76.1.27-1.3 1.59-2.8 2.88-3.44L18 6.23z"/>
</svg>`.replace(/\n/g, "");

  const $$ = (root, selector) => Array.from(root.querySelectorAll(selector));

  // "> " repeated depth times; trailing=false drops the last space for bare
  // separator lines and empty quoted lines.
  const depthPrefix = (depth, trailing) => (trailing ? "> ".repeat(depth) : "> ".repeat(depth).trimEnd());

  // entry = { text, name, handle }. The attribution line is part of the
  // entry's block so it sits at the same depth as the text.
  const entryText = ({ text, name, handle }) => {
    if (!handle) return text;
    const who = `${name ? `${name} ` : ""}[<plain>@${handle}</plain>](https://twitter.com/${handle})`;
    return `${text}\n\u2015 ${who}`;
  };

  const quoteBlock = (text, depth) =>
    text
      .split("\n")
      .map((line) => (line ? depthPrefix(depth, true) + line : depthPrefix(depth, false)))
      .join("\n");

  // chain: oldest ancestor first, the selected post last. The selected
  // post gets depth 1 ("> "), its parent depth 2 ("> > "), and so on. Between
  // a block at depth d+1 and the next at depth d there is a bare separator at
  // depth d (markdown needs it to close the deeper quote).
  const buildQuote = (chain, url) => {
    const parts = [];
    const n = chain.length;
    chain.slice(0, -1).forEach((entry, i) => {
      const depth = n - i;
      parts.push(quoteBlock(entryText(entry), depth), depthPrefix(depth - 1, false));
    });
    parts.push(quoteBlock(entryText(chain[n - 1]), 1));
    return `${parts.join("\n")}\n\n<small>${url}</small>`;
  };

  // X renders emoji as <img alt="emoji"> (and sometimes svg), which innerText
  // drops. Walk the nodes and use the alt text so emojis are copied.
  const extractText = (root) => {
    let out = "";
    const walk = (node) => {
      for (let c = node.firstChild; c; c = c.nextSibling) {
        if (c.nodeType === Node.TEXT_NODE) out += c.nodeValue;
        else if (c.nodeType === Node.ELEMENT_NODE) {
          if (c.tagName === "IMG") out += c.getAttribute("alt") ?? "";
          else if (c.tagName === "BR") out += "\n";
          else walk(c);
        }
      }
    };
    walk(root);
    return out;
  };

  // Display name and handle from a [data-testid="User-Name"] element. The
  // name is the first child block (emoji via alt text); the handle is the
  // "@something" text in the second block.
  const authorFrom = (el) => {
    if (!el) return { name: "", handle: "" };
    const first = el.firstElementChild;
    const name = first ? extractText(first).replace(/\s+/g, " ").trim() : "";
    const [, handle = ""] = (el.textContent ?? "").match(/@([A-Za-z0-9_]{1,15})/) ?? [];
    return { name, handle };
  };

  // The embedded quoted-post card (role="link") an element sits in, if any.
  const cardOf = (article, el) => {
    const card = el.closest('[role="link"]');
    return card && article.contains(card) && card !== article ? card : null;
  };

  const tweetInfo = (article) => {
    // The post's own text is the first tweetText that is not inside an
    // embedded quoted-post card. Quoted cards are collected separately and
    // treated as sitting directly above the post.
    let textEl = null;
    const quoted = [];
    for (const el of $$(article, '[data-testid="tweetText"]')) {
      const card = cardOf(article, el);
      if (card) {
        const { name, handle } = authorFrom(card.querySelector('[data-testid="User-Name"]'));
        quoted.push({ text: extractText(el), name, handle });
      } else textEl ??= el;
    }
    const text = textEl ? extractText(textEl) : "";
    const userEl = $$(article, '[data-testid="User-Name"]').find((el) => !cardOf(article, el)) ?? null;
    const author = authorFrom(userEl);

    let url = article.querySelector("time")?.closest("a[href]")?.getAttribute("href") ?? null;
    url ??=
      $$(article, 'a[href*="/status/"]')
        .map((a) => a.getAttribute("href"))
        .find((href) => /\/status\/\d+/.test(href)) ?? null;
    if (!url) return null;

    const m = url.match(/\/([A-Za-z0-9_]+)\/status\/(\d+)/);
    if (!m) return null;
    return {
      text,
      name: author.name,
      handle: m[1],
      quoted,
      url: `https://twitter.com/${m[1]}/status/${m[2]}`,
    };
  };

  // A post's chain entries: its quoted post(s) first (they count as the
  // post directly above it), then the post itself.
  const entriesFor = ({ quoted, text, name, handle }) => [...quoted, { text, name, handle }];

  const statusIdFromLocation = () => location.pathname.match(/\/status\/(\d+)/)?.[1] ?? null;

  // Returns { texts: [oldest..selected], url } (entries) or null when the post
  // has no usable permalink. Thread ancestors are only collected on a
  // permalink page (/user/status/id): there, every article above the focused
  // post is part of its thread. Clicking an ancestor quotes the chain up to
  // that post; clicking a reply below the focused post quotes it alone.
  const collectChain = (clicked) => {
    const clickedInfo = tweetInfo(clicked);
    if (!clickedInfo) return null;

    const single = { texts: entriesFor(clickedInfo), url: clickedInfo.url };
    const statusId = statusIdFromLocation();
    if (!statusId) return single;

    const articles = $$(document, "article");
    const clickedIdx = articles.indexOf(clicked);
    if (clickedIdx < 0) return single;

    const focusedIdx = articles.findIndex((a) => tweetInfo(a)?.url.includes(`/status/${statusId}`));
    if (focusedIdx < 0 || clickedIdx > focusedIdx) return single;

    const texts = articles
      .slice(0, clickedIdx + 1)
      .flatMap((a) => {
        const info = tweetInfo(a);
        return info ? entriesFor(info) : [];
      });
    return { texts, url: clickedInfo.url };
  };

  const setClipboard = async (value) => {
    if (typeof GM_setClipboard === "function") {
      try {
        GM_setClipboard(value, "text");
        return true;
      } catch {}
    }
    try {
      await navigator.clipboard.writeText(value);
      return true;
    } catch {
      return false;
    }
  };

  const flash = (btn, ok) => {
    const inner = btn.querySelector(".qc-icon-wrap");
    if (!inner) return;
    inner.style.color = ok ? "rgb(0, 186, 124)" : "rgb(249, 24, 128)";
    setTimeout(() => {
      inner.style.color = "";
    }, FLASH_MS);
  };

  const onCopyClick = async (ev) => {
    ev.preventDefault();
    ev.stopPropagation();
    const btn = ev.currentTarget;
    const article = btn.closest("article");
    const result = article && collectChain(article);
    if (!result) return flash(btn, false);
    flash(btn, await setClipboard(buildQuote(result.texts, result.url)));
  };

  const makeButton = () => {
    const btn = document.createElement("button");
    btn.setAttribute(BTN_ATTR, "1");
    btn.setAttribute("aria-label", "Copy as quote");
    btn.setAttribute("title", "Copy as quote");
    btn.type = "button";
    btn.className = "qc-btn";
    btn.innerHTML = `<span class="qc-icon-wrap">${ICON_SVG}</span>`;
    btn.addEventListener("click", onCopyClick);
    return btn;
  };

  const injectInto = (article) => {
    const group = article.querySelector('div[role="group"]');
    if (!group || group.querySelector(`[${BTN_ATTR}]`)) return;

    // Flex wrapper with zero line-height so it adds no height to the bar.
    const wrap = document.createElement("div");
    wrap.className = "qc-wrap";
    wrap.append(makeButton());

    let anchor = Array.from(group.children).find(
      (el) => el.querySelector('[aria-label*="Grok" i]') || /grok/i.test(el.getAttribute("aria-label") ?? "")
    );
    if (!anchor) {
      anchor = group.querySelector('[aria-label="Share post"], [data-testid="caret"]');
      while (anchor?.parentElement && anchor.parentElement !== group) anchor = anchor.parentElement;
    }
    if (anchor?.parentElement === group) group.insertBefore(wrap, anchor);
    else group.append(wrap);
  };

  const injectAll = (root) => {
    if (root.nodeType !== Node.ELEMENT_NODE && root.nodeType !== Node.DOCUMENT_NODE) return;
    const articles = root.matches?.("article") ? [root] : $$(root, "article");
    articles.forEach(injectInto);
  };

  const installStyles = () => {
    if (document.getElementById("qc-styles")) return;
    const style = document.createElement("style");
    style.id = "qc-styles";
    // 28px hit area fits inside the 34.75px native bar height; flex wrapper
    // with line-height:0 avoids the inline baseline gap that added padding.
    style.textContent = `
      .qc-wrap{display:flex;align-items:center;align-self:center;line-height:0;}
      .qc-btn{display:flex;align-items:center;background:transparent;border:0;padding:0;margin:0;cursor:pointer;font:inherit;line-height:0;color:inherit;}
      .qc-btn .qc-icon-wrap{display:flex;align-items:center;justify-content:center;width:28px;height:28px;border-radius:9999px;color:rgb(113,118,123);transition:background-color 0.2s,color 0.2s;}
      .qc-btn:hover .qc-icon-wrap{background-color:rgba(29,155,240,0.1);color:rgb(29,155,240);}
    `;
    document.head.append(style);
  };

  installStyles();
  injectAll(document.body);

  let scheduled = false;
  new MutationObserver((mutations) => {
    if (scheduled) return;
    scheduled = true;
    setTimeout(() => {
      scheduled = false;
      for (const { addedNodes } of mutations) addedNodes.forEach(injectAll);
      injectAll(document.body);
    }, 150);
  }).observe(document.body, { childList: true, subtree: true });
})();
