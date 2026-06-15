(function () {
  "use strict";

  const DEFAULTS = {
    enabled:    true,
    pageTheme:  "auto",
    centered:   true,
    hiddenSide: false,
    hotReload:  false,
    math:       true,
    mermaid:    true,
  };

  function isMarkdown() {
    const ct = document.contentType || "";
    // HTML pages are never raw markdown — covers GitHub blob pages, wikis, etc.
    if (ct === "text/html") return false;
    const path = window.location.pathname.toLowerCase().split("?")[0];
    if (/\.(md|mkd|mdx|markdown)$/.test(path)) return true;
    return ct === "text/markdown" || ct === "text/x-markdown";
  }

  if (!isMarkdown()) return;

  function injectStylesheet(path) {
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = chrome.runtime.getURL(path);
    document.head.appendChild(link);
  }

  injectStylesheet("lib/katex.min.css");
  injectStylesheet("src/style.css");

  // Ask background to inject libs via chrome.scripting (CSP-exempt, isolated world).
  chrome.runtime.sendMessage({ action: "injectLibs" }, (res) => {
    if (res?.error) console.error("[md-reader] injectLibs failed:", res.error);
  });

  let settings = { ...DEFAULTS };
  let lastRawText = "";
  let hotReloadTimer = null;
  let scrollTimer = null;

  function loadSettings(cb) {
    try {
      chrome.runtime.sendMessage({ action: "getSettings" }, (data) => {
        if (data) settings = { ...DEFAULTS, ...data };
        cb();
      });
    } catch (_) {
      cb();
    }
  }

  function getRawText() {
    const pre = document.body.querySelector("pre");
    return pre ? pre.innerText : document.body.innerText;
  }

  function stripFrontmatter(text) {
    return text.replace(/^---[\s\S]+?---\n/, "");
  }

  // Math: extract $...$ and $$...$$ before marked runs to prevent mangling,
  // render with KaTeX, then splice the rendered HTML back in after.
  const MATH_STORE = [];

  function extractMath(text) {
    MATH_STORE.length = 0;
    let idx = 0;

    text = text.replace(/\$\$([\s\S]+?)\$\$/g, (_, expr) => {
      const key = `\x02MATH_BLOCK_${idx++}\x03`;
      try {
        MATH_STORE.push({ key, html: katex.renderToString(expr.trim(), { displayMode: true, throwOnError: false }) });
      } catch (_) {
        MATH_STORE.push({ key, html: `<pre class="katex-error">${expr}</pre>` });
      }
      return key;
    });

    text = text.replace(/\$([^\n$]+?)\$/g, (_, expr) => {
      const key = `\x02MATH_INLINE_${idx++}\x03`;
      try {
        MATH_STORE.push({ key, html: katex.renderToString(expr.trim(), { displayMode: false, throwOnError: false }) });
      } catch (_) {
        MATH_STORE.push({ key, html: `<code class="katex-error">${expr}</code>` });
      }
      return key;
    });

    return text;
  }

  function restoreMath(html) {
    for (const { key, html: mathHtml } of MATH_STORE) {
      html = html.split(key).join(mathHtml);
    }
    return html;
  }

  const ALERT_TYPES = {
    NOTE:      { icon: "ℹ", cls: "alert-note" },
    TIP:       { icon: "✓", cls: "alert-tip" },
    IMPORTANT: { icon: "★", cls: "alert-important" },
    WARNING:   { icon: "⚠", cls: "alert-warning" },
    CAUTION:   { icon: "✕", cls: "alert-caution" },
  };

  function processAlerts(html) {
    return html.replace(
      /<blockquote>\s*<p>\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]([\s\S]*?)<\/blockquote>/gi,
      (_, type, content) => {
        const { icon, cls } = ALERT_TYPES[type.toUpperCase()] || ALERT_TYPES.NOTE;
        const label = type.charAt(0) + type.slice(1).toLowerCase();
        return `<div class="md-alert ${cls}"><div class="md-alert-title"><span class="md-alert-icon">${icon}</span>${label}</div><div class="md-alert-body">${content.trim()}</div></div>`;
      }
    );
  }

  const EMOJI_MAP = {
    smile:"😄", laughing:"😆", blush:"😊", heart_eyes:"😍", kissing_heart:"😘",
    wink:"😉", ok_hand:"👌", thumbsup:"👍", thumbsdown:"👎", clap:"👏",
    wave:"👋", point_right:"👉", point_left:"👈", raised_hands:"🙌",
    pray:"🙏", muscle:"💪", fire:"🔥", star:"⭐", sparkles:"✨", tada:"🎉",
    rocket:"🚀", zap:"⚡", bug:"🐛", warning:"⚠️", white_check_mark:"✅",
    x:"❌", heavy_check_mark:"✔️", question:"❓", exclamation:"❗",
    information_source:"ℹ️", memo:"📝", book:"📖", link:"🔗", lock:"🔒",
    key:"🔑", hammer:"🔨", wrench:"🔧", gear:"⚙️", package:"📦",
    computer:"💻", phone:"📱", email:"📧", calendar:"📅", clock:"🕐",
    hourglass:"⌛", mag:"🔍", chart_with_upwards_trend:"📈", dollar:"💵",
    bulb:"💡", speech_balloon:"💬", heart:"❤️", broken_heart:"💔",
    eyes:"👀", see_no_evil:"🙈", thinking:"🤔", sweat_smile:"😅",
    joy:"😂", sob:"😭", angry:"😠", cold_sweat:"😰", dizzy_face:"😵",
    sunglasses:"😎", nerd_face:"🤓", robot:"🤖", ghost:"👻", skull:"💀",
  };

  function processEmoji(text) {
    return text.replace(/:([a-z0-9_+-]+):/g, (match, name) => EMOJI_MAP[name] || match);
  }

  function setupMarked() {
    marked.use({
      gfm: true,
      breaks: false,
      pedantic: false,
      renderer: {
        heading({ tokens, depth }) {
          const text = this.parser.parseInline(tokens);
          const slug = text
            .replace(/<[^>]+>/g, "")
            .toLowerCase()
            .replace(/[^\w\s-]/g, "")
            .trim()
            .replace(/\s+/g, "-");
          return `<h${depth} id="${slug}">${text}</h${depth}>\n`;
        },

        link({ href, title, tokens }) {
          const text = this.parser.parseInline(tokens);
          const isExternal = href && /^https?:\/\//.test(href);
          const titleAttr = title ? ` title="${title}"` : "";
          const target = isExternal ? ' target="_blank" rel="noopener noreferrer"' : "";
          return `<a href="${href}"${titleAttr}${target}>${text}</a>`;
        },

        code({ text, lang }) {
          if (lang === "mermaid") {
            return `<div class="mermaid-pending">${text}</div>\n`;
          }
          let highlighted;
          if (lang && hljs.getLanguage(lang)) {
            try { highlighted = hljs.highlight(text, { language: lang }).value; }
            catch (_) { highlighted = hljs.highlightAuto(text).value; }
          } else {
            highlighted = hljs.highlightAuto(text).value;
          }
          const langClass = lang ? ` class="language-${lang} hljs"` : ' class="hljs"';
          return `<pre><code${langClass}>${highlighted}</code></pre>\n`;
        },
      },
    });
  }

  function renderMarkdown(raw, cfg) {
    let text = stripFrontmatter(raw);
    if (cfg.math) text = extractMath(text);
    text = processEmoji(text);
    let html = marked.parse(text);
    if (cfg.math) html = restoreMath(html);
    return processAlerts(html);
  }

  function effectiveTheme(pageTheme) {
    if (pageTheme !== "auto") return pageTheme;
    return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  }

  function applyTheme(pageTheme) {
    document.documentElement.setAttribute("data-md-theme", effectiveTheme(pageTheme));
  }

  function buildToc(article) {
    const headings = [...article.querySelectorAll("h1,h2,h3,h4,h5,h6")];
    if (headings.length < 2) return null;

    const nav = document.createElement("nav");
    nav.className = "md-toc";
    nav.setAttribute("aria-label", "Table of contents");

    const ul = document.createElement("ul");
    const minLevel = Math.min(...headings.map((h) => parseInt(h.tagName[1])));

    for (const h of headings) {
      const level = parseInt(h.tagName[1]) - minLevel;
      const li = document.createElement("li");
      li.style.paddingLeft = `${level * 12}px`;
      const a = document.createElement("a");
      a.href = `#${h.id}`;
      a.textContent = h.textContent;
      a.addEventListener("click", (e) => {
        e.preventDefault();
        h.scrollIntoView({ behavior: "smooth" });
        history.replaceState(null, "", `#${h.id}`);
      });
      li.appendChild(a);
      ul.appendChild(li);
    }

    nav.appendChild(ul);
    return { nav, headings };
  }

  function updateActiveTocLink(headings, nav) {
    if (!nav) return;
    const scrollY = window.scrollY + 80;
    let active = headings[0];
    for (const h of headings) {
      if (h.offsetTop <= scrollY) active = h;
      else break;
    }
    nav.querySelectorAll("a").forEach((a) => {
      a.classList.toggle("active", a.getAttribute("href") === `#${active?.id}`);
    });
  }

  function injectCopyButtons(root) {
    root.querySelectorAll("pre").forEach((pre) => {
      const code = pre.querySelector("code");
      if (!code) return;
      const btn = document.createElement("button");
      btn.className = "md-copy-btn";
      btn.title = "Copy code";
      btn.textContent = "Copy";
      btn.addEventListener("click", () => {
        navigator.clipboard.writeText(code.innerText).then(() => {
          btn.textContent = "✓ Copied";
          btn.classList.add("copied");
          setTimeout(() => { btn.textContent = "Copy"; btn.classList.remove("copied"); }, 2000);
        });
      });
      pre.style.position = "relative";
      pre.appendChild(btn);
    });
  }

  function initLightbox(root) {
    root.querySelectorAll("img").forEach((img) => {
      img.style.cursor = "zoom-in";
      img.addEventListener("click", () => {
        const overlay = document.createElement("div");
        overlay.className = "md-lightbox";
        const inner = document.createElement("div");
        inner.className = "md-lightbox-inner";
        const big = document.createElement("img");
        big.src = img.src;
        big.alt = img.alt;
        inner.appendChild(big);
        overlay.appendChild(inner);
        document.body.appendChild(overlay);

        const close = () => overlay.remove();
        overlay.addEventListener("click", (e) => { if (e.target === overlay) close(); });
        document.addEventListener("keydown", function esc(e) {
          if (e.key === "Escape") { close(); document.removeEventListener("keydown", esc); }
        });
      });
    });
  }

  function renderMermaid(root, theme) {
    const blocks = root.querySelectorAll(".mermaid-pending");
    if (!blocks.length) return;

    mermaid.initialize({
      startOnLoad: false,
      theme: effectiveTheme(theme) === "dark" ? "dark" : "default",
      securityLevel: "loose",
    });

    blocks.forEach((block, i) => {
      const src = block.textContent;
      const id = `mermaid-${Date.now()}-${i}`;
      mermaid.render(id, src)
        .then(({ svg }) => {
          const wrapper = document.createElement("div");
          wrapper.className = "mermaid-diagram";
          wrapper.innerHTML = svg;
          block.replaceWith(wrapper);
        })
        .catch((err) => {
          block.className = "mermaid-error";
          block.textContent = `Mermaid error: ${err.message}`;
        });
    });
  }

  let tocData = null;

  function render(rawText, cfg) {
    lastRawText = rawText;

    const htmlContent = renderMarkdown(rawText, cfg);

    const h1Match = rawText.match(/^#\s+(.+)/m);
    const pageTitle = h1Match
      ? h1Match[1].replace(/[*_`]/g, "").trim()
      : decodeURIComponent(window.location.pathname.split("/").pop().replace(/\.(md|mkd|mdx|markdown)$/i, ""));

    document.title = pageTitle;
    applyTheme(cfg.pageTheme);

    const article = document.createElement("article");
    article.className = "md-article";
    article.innerHTML = htmlContent;

    tocData = buildToc(article);
    const hasToc = !!tocData;

    document.body.innerHTML = "";

    const layout = document.createElement("div");
    layout.className = "md-layout" +
      (cfg.centered ? " md-centered" : "") +
      (cfg.hiddenSide || !hasToc ? " md-no-sidebar" : "");

    if (hasToc && !cfg.hiddenSide) layout.appendChild(tocData.nav);

    const main = document.createElement("main");
    main.className = "md-main";
    main.appendChild(article);
    layout.appendChild(main);

    const toolbar = document.createElement("div");
    toolbar.className = "md-toolbar";

    const rawBtn = document.createElement("button");
    rawBtn.className = "md-toolbar-btn";
    rawBtn.title = "Toggle raw markdown";
    rawBtn.textContent = "{ }";
    let showingRaw = false;
    rawBtn.addEventListener("click", () => {
      showingRaw = !showingRaw;
      article.style.display = showingRaw ? "none" : "";
      rawPre.style.display = showingRaw ? "" : "none";
      rawBtn.classList.toggle("active", showingRaw);
    });
    toolbar.appendChild(rawBtn);

    const topBtn = document.createElement("button");
    topBtn.className = "md-toolbar-btn md-top-btn";
    topBtn.title = "Back to top";
    topBtn.textContent = "↑";
    topBtn.style.display = "none";
    topBtn.addEventListener("click", () => window.scrollTo({ top: 0, behavior: "smooth" }));
    toolbar.appendChild(topBtn);

    document.body.appendChild(layout);
    document.body.appendChild(toolbar);

    const rawPre = document.createElement("pre");
    rawPre.className = "md-raw-pre";
    rawPre.textContent = rawText;
    rawPre.style.display = "none";
    main.insertBefore(rawPre, article);

    injectCopyButtons(article);
    initLightbox(article);
    document.querySelectorAll("pre code:not(.hljs)").forEach((b) => hljs.highlightElement(b));

    if (cfg.mermaid) renderMermaid(article, cfg.pageTheme);

    window.addEventListener("scroll", () => {
      if (scrollTimer) clearTimeout(scrollTimer);
      scrollTimer = setTimeout(() => {
        topBtn.style.display = window.scrollY > 300 ? "" : "none";
        if (tocData) updateActiveTocLink(tocData.headings, tocData.nav);
      }, 50);
    }, { passive: true });

    if (tocData) updateActiveTocLink(tocData.headings, tocData.nav);
    if (window.location.hash) {
      const target = document.getElementById(window.location.hash.slice(1));
      if (target) setTimeout(() => target.scrollIntoView({ behavior: "smooth" }), 100);
    }

    if (hasToc) {
      document.addEventListener("click", (e) => {
        if (window.innerWidth < 960 &&
            tocData?.nav &&
            !tocData.nav.contains(e.target) &&
            !e.target.closest(".md-toolbar-btn")) {
          tocData.nav.classList.remove("md-toc-open");
        }
      });
    }
  }

  function startHotReload() {
    stopHotReload();
    // file:// URLs cannot be fetched by service workers
    if (window.location.protocol === "file:") return;
    hotReloadTimer = setInterval(() => {
      chrome.runtime.sendMessage({ action: "fetch", url: window.location.href }, (res) => {
        if (res?.text && res.text !== lastRawText) render(res.text, settings);
      });
    }, 1000);
  }

  function stopHotReload() {
    if (hotReloadTimer) { clearInterval(hotReloadTimer); hotReloadTimer = null; }
  }

  chrome.runtime.onMessage.addListener((msg) => {
    if (msg.action === "libsReady") {
      setupMarked();
      loadSettings(() => {
        if (!settings.enabled) return;
        const rawText = getRawText();
        if (!rawText || !rawText.trim()) return;
        render(rawText, settings);
        if (settings.hotReload) startHotReload();
      });
      return;
    }

    if (msg.action !== "settingChanged") return;
    const { key, value } = msg;
    settings[key] = value;

    switch (key) {
      case "enabled":
        // Reload to either restore the plain-text view (off) or re-render (on).
        window.location.reload();
        break;
      case "pageTheme":
        applyTheme(value);
        if (settings.mermaid) renderMermaid(document.querySelector(".md-article"), value);
        break;
      case "centered":
        document.querySelector(".md-layout")?.classList.toggle("md-centered", value);
        break;
      case "hiddenSide":
        if (tocData?.nav) {
          if (value) tocData.nav.remove();
          else document.querySelector(".md-layout")?.prepend(tocData.nav);
          document.querySelector(".md-layout")?.classList.toggle("md-no-sidebar", value || !tocData);
        }
        break;
      case "hotReload":
        value ? startHotReload() : stopHotReload();
        break;
      case "math":
      case "mermaid":
        render(lastRawText, settings);
        break;
    }
  });

  window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => {
    if (settings.pageTheme === "auto") {
      applyTheme("auto");
      if (settings.mermaid) renderMermaid(document.querySelector(".md-article"), "auto");
    }
  });

})();
