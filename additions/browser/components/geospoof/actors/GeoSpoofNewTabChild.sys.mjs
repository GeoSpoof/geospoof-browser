/* Copyright (c) 2026 GeoSpoof LLC.
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/**
 * The new tab's place card (docs/decisions.md, "The new tab shows where websites see you"), on
 * about:home and about:newtab only, in their privileged content process. Draws
 * section.geospoof-place immediately before Activity Stream's h1.logo-and-wordmark-wrapper,
 * whose row the stylesheet then hides, and keeps it there while React re-renders. No card when
 * the parent published none (no display data) or the page has no logo row (search and logo off).
 *
 * Everything shown comes from the model GeoSpoofDisplay.sys.mjs publishes in sharedData; the pin
 * is inline SVG from the same model, so nothing is loaded from the page.
 */

const SHARED_KEY = "GeoSpoof:newtab";
const SHEET_URL = "chrome://geospoof-ui/content/newtab.css";
const SVG_NS = "http://www.w3.org/2000/svg";

export class GeoSpoofNewTabChild extends JSWindowActorChild {
  handleEvent(event) {
    if (event.type === "DOMContentLoaded") {
      this.#start();
    }
  }

  #observer = null;
  #onChange = null;
  #card = null;
  #key = null;

  #start() {
    if (this.#observer) {
      return;
    }
    const win = this.contentWindow;
    if (!win) {
      return;
    }
    try {
      win.windowUtils.loadSheetUsingURIString(SHEET_URL, win.windowUtils.AUTHOR_SHEET);
    } catch (e) {
      console.error(`GeoSpoof new tab: couldn't load ${SHEET_URL}: ${e}`);
    }
    this.#onChange = event => {
      if (event.changedKeys.includes(SHARED_KEY)) {
        this.#key = null;
        this.#place();
      }
    };
    Services.cpmm.sharedData.addEventListener("change", this.#onChange);
    this.#observer = new win.MutationObserver(() => this.#place());
    this.#observer.observe(this.document, { childList: true, subtree: true });
    this.#place();
  }

  /** Put the card (or none) where it belongs; cheap when nothing changed. */
  #place() {
    const doc = this.document;
    if (!doc) {
      return;
    }
    const value = Services.cpmm.sharedData.get(SHARED_KEY) ?? null;
    const logo = doc.querySelector("h1.logo-and-wordmark-wrapper");
    if (!value?.model || !logo) {
      this.#remove();
      return;
    }
    const key = JSON.stringify(value.model);
    if (!this.#card || this.#key !== key) {
      const card = this.#render(value);
      this.#card?.replaceWith(card);
      this.#card = card;
      this.#key = key;
    }
    if (logo.previousElementSibling !== this.#card) {
      logo.before(this.#card);
    }
  }

  #remove() {
    this.#card?.remove();
    this.#card = null;
    this.#key = null;
  }

  #render({ model, glyph }) {
    const doc = this.document;
    const card = doc.createElement("section");
    card.className = "geospoof-place";
    card.dataset.state = model.state;
    if (model.off) {
      card.dataset.off = "";
    }
    const pin = this.#pin(glyph);
    if (pin) {
      card.append(pin);
    }
    const heading = doc.createElement("h2");
    heading.className = "geospoof-place-heading";
    heading.textContent = model.heading;
    card.append(heading);
    const row = doc.createElement("p");
    row.className = "geospoof-place-row";
    if (model.line) {
      const line = doc.createElement("span");
      line.className = "geospoof-place-line";
      line.textContent = model.line;
      row.append(line);
    }
    const button = doc.createElement("button");
    button.className = "geospoof-place-action";
    button.type = "button";
    button.textContent = model.actionLabel;
    button.addEventListener("click", () => {
      this.sendAsyncMessage("GeoSpoof:NewTabAction", { action: model.action });
    });
    row.append(button);
    card.append(row);
    return card;
  }

  /** The pin as inline SVG, from the master's text: its one path, no title (a tooltip). */
  #pin(text) {
    if (typeof text !== "string" || !text) {
      return null;
    }
    const parsed = new this.contentWindow.DOMParser().parseFromString(text, "image/svg+xml");
    const source = parsed.documentElement;
    if (source?.namespaceURI !== SVG_NS || source.localName !== "svg") {
      return null;
    }
    const svg = this.document.createElementNS(SVG_NS, "svg");
    svg.setAttribute("viewBox", source.getAttribute("viewBox") ?? "0 0 1024 1024");
    svg.setAttribute("class", "geospoof-place-pin");
    svg.setAttribute("aria-hidden", "true");
    for (const path of source.querySelectorAll("path")) {
      const copy = this.document.createElementNS(SVG_NS, "path");
      for (const name of ["d", "fill", "fill-rule"]) {
        if (path.hasAttribute(name)) {
          copy.setAttribute(name, path.getAttribute(name));
        }
      }
      svg.append(copy);
    }
    return svg;
  }

  didDestroy() {
    this.#observer?.disconnect();
    this.#observer = null;
    if (this.#onChange) {
      Services.cpmm.sharedData.removeEventListener("change", this.#onChange);
      this.#onChange = null;
    }
    this.#card = null;
  }
}
