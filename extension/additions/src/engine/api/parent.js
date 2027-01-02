/**
 * GeoSpoof Browser addition (Apache-2.0, part of the extension copy built into the browser).
 *
 * The `geospoofEngine` experiment API's parent script. Runs in the browser's parent process for
 * the built-in add-on only (experiment APIs need a privileged add-on), and forwards to the
 * engine module with the calling add-on's id, which the module checks
 * (GeoSpoof/geospoof-browser docs/blueprint.md 4.1, 4.3).
 *
 * `onCommand` and `reply` carry the browser's own buttons (the new tab's, the toolbar's, the
 * welcome page's) to the add-on, which runs each through its own message handler and answers
 * with `reply` (GeoSpoofCommands.sys.mjs; docs/decisions.md, "The browser's buttons change
 * settings through the add-on's own messages").
 */
/* global ExtensionAPI, ExtensionCommon, ExtensionUtils, ChromeUtils */
"use strict";

const lazy = {};
ChromeUtils.defineESModuleGetters(lazy, {
  GeoSpoofCommands: "resource:///modules/geospoof/GeoSpoofCommands.sys.mjs",
  GeoSpoofEngine: "resource:///modules/geospoof/GeoSpoofEngine.sys.mjs",
});

this.geospoofEngine = class extends ExtensionAPI {
  onStartup() {}

  getAPI(context) {
    const callerId = context.extension.id;
    // A plain Error reaches the add-on as "An unexpected error occurred"; an ExtensionError
    // keeps the message that names the field.
    const asExtensionError = (error) => {
      throw new ExtensionUtils.ExtensionError(error instanceof Error ? error.message : String(error));
    };
    return {
      geospoofEngine: {
        setPolicy: (policy) =>
          lazy.GeoSpoofEngine.setPolicy(policy, callerId).catch(asExtensionError),
        getState: () => Promise.resolve(lazy.GeoSpoofEngine.getState()),
        onCommand: new ExtensionCommon.EventManager({
          context,
          name: "geospoofEngine.onCommand",
          register: (fire) => lazy.GeoSpoofCommands.addListener((command) => fire.async(command)),
        }).api(),
        reply: (id, result) => {
          lazy.GeoSpoofCommands.reply(id, callerId, result);
          return Promise.resolve();
        },
      },
    };
  }
};
