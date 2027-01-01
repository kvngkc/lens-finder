// Shows one page of the site at a time. Each [data-page] section is a page with its own
// address (#lenses), so links, the back button and bookmarks work. They share one document
// because the agents run in it: loading another document would end a running conversation.
export function startPages(onShow) {
  const pages = [...document.querySelectorAll("[data-page]")];
  const siteName = document.title;
  let shown = null;

  function show(focus) {
    const page = pages.find((item) => `#${item.id}` === location.hash) || pages[0];
    if (page === shown) return;
    shown = page;
    for (const item of pages) item.hidden = item !== page;
    for (const link of document.querySelectorAll("nav a")) {
      if (link.hash === `#${page.id}`) link.setAttribute("aria-current", "page");
      else link.removeAttribute("aria-current");
    }
    document.title = page === pages[0] ? siteName : `${page.dataset.page}, ${siteName.split(":")[0]}`;
    window.scrollTo(0, 0);
    if (focus) {
      const title = page.querySelector("h1, h2");
      title.tabIndex = -1;
      title.focus({ preventScroll: true });
    }
    onShow?.(page.id);
  }

  addEventListener("hashchange", () => show(true));
  show(false);
}
