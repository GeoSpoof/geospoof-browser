/* Copyright (c) 2026 GeoSpoof LLC.
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/**
 * about:geospoof-welcome, the page a new profile opens first (docs/decisions.md, "A welcome page
 * on first launch"; the branding's startup.homepage_welcome_url). The same shape as
 * about:debugging (devtools/startup/AboutDebuggingRegistration.sys.mjs): a parent-process page
 * with the system principal, so it can send the add-on commands (GeoSpoofCommands.sys.mjs)
 * directly. Its flags have no URI_SAFE_FOR_UNTRUSTED_CONTENT, so no web page can link to, frame
 * or fetch it, and its files are in chrome://geospoof-ui/, which a page can't load either.
 */

const { nsIAboutModule } = Ci;

export const WELCOME_URL = "about:geospoof-welcome";
const PAGE = "chrome://geospoof-ui/content/welcome.html";

export class AboutGeoSpoofWelcome {
  classDescription = WELCOME_URL;
  classID = Components.ID("129efd1b-5aee-4190-a49e-15349b1c14d1");
  contractID = "@mozilla.org/network/protocol/about;1?what=geospoof-welcome";
  QueryInterface = ChromeUtils.generateQI([nsIAboutModule]);

  newChannel(_uri, loadInfo) {
    const chan = Services.io.newChannelFromURIWithLoadInfo(Services.io.newURI(PAGE), loadInfo);
    chan.owner = Services.scriptSecurityManager.getSystemPrincipal();
    return chan;
  }

  getURIFlags() {
    return (
      nsIAboutModule.ALLOW_SCRIPT |
      nsIAboutModule.IS_SECURE_CHROME_UI |
      nsIAboutModule.HIDE_FROM_ABOUTABOUT
    );
  }

  getChromeURI(_uri) {
    return Services.io.newURI(PAGE);
  }
}
