/**
 * GeoSpoof Browser addition (Apache-2.0, part of the extension copy built into the browser).
 *
 * The `geospoofEngine` experiment API's parent script. Runs in the browser's parent process for
 * the built-in add-on only (experiment APIs need a privileged add-on), and forwards to the
 * engine module with the calling add-on's id, which the module checks
 * (GeoSpoof/geospoof-browser docs/blueprint.md 4.1, 4.3).
 */
/* global ExtensionAPI, ExtensionUtils, ChromeUtils */
"use strict";

const lazy = {};
ChromeUtils.defineESModuleGetters(lazy, {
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
      },
    };
  }
};
