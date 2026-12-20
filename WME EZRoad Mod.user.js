// ==UserScript==
// @name         WME EZRoad Mod
// @namespace    https://greasyfork.org/users/1087400
// @version      2.7.8.3
// @description  Easily update roads
// @author       https://greasyfork.org/en/users/1087400-kid4rm90s
// @include 	   /^https:\/\/(www|beta)\.waze\.com\/(?!user\/)(.{2,6}\/)?editor.*$/
// @exclude      https://www.waze.com/user/*editor/*
// @exclude      https://www.waze.com/*/user/*editor/*
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_xmlhttpRequest
// @grant        GM_info
// @grant        unsafeWindow
// @icon         https://www.google.com/s2/favicons?sz=64&domain=waze.com
// @license      GNU GPL(v3)
// @connect      greasyfork.org
// @require      https://cdn.jsdelivr.net/npm/@turf/turf@7/turf.min.js
// @require      https://greasyfork.org/scripts/560385/code/WazeToastr.js
// @require      https://update.greasyfork.org/scripts/597539/WME%20Key%20Codes.js
// @downloadURL https://update.greasyfork.org/scripts/528552/WME%20EZRoad%20Mod.user.js
// @updateURL https://update.greasyfork.org/scripts/528552/WME%20EZRoad%20Mod.meta.js

// ==/UserScript==

/*Script modified from WME EZRoad (https://greasyfork.org/en/scripts/518381-wme-ezsegments) original author: Michaelrosstarr and thanks to him*/
/*For the toggling U-turns feature, code is adapted from WME Switch Uturns (https://greasyfork.org/en/scripts/457553-wme-switch-uturns) original authors: ixxvivxxi, uranik, turbopirate, AntonShevchuk and thanks to them*/
/*For the segment connection validation logic, approach adapted from WME Validator (https://greasyfork.org/en/scripts/1571-wme-validator) — checks 107/108 'Node A/B: No connection (slow)' — thanks to the validator team*/

(function main() {
  ('use strict');
  const updateMessage = `<strong>Version 2.7.8.3 - 2026-12-20:</strong><br>
   - Added <b>Remember last surface type (Beta)</b> option (default off) for WME Beta's new Surface type control (compact chips and non-compact dropdown), gated to <code>beta.waze.com</code>.<br>
   - Auto-applies the remembered surface type on Quick Update Segment (button or shortcut), road-type chip clicks, and Auto-apply to new segments (excluding Walking Trail, Pedestrian Boardwalk, and Stairway) via DOM without conflicting with the Unpaved flag.<br>
   - Added a theme-aware <code>Auto: &lt;Surface&gt;</code> badge and dashed chip/option highlight in the edit panel so the remembered surface type stays visibly clear.<br><br>
`;
  const scriptName = GM_info.script.name;
  const scriptVersion = GM_info.script.version;
  const downloadUrl = 'https://greasyfork.org/en/scripts/528552-wme-ezroad-mod/code/WME%20EZRoad%20Mod.user.js';
  const forumURL = 'https://greasyfork.org/scripts/528552-wme-ezroad-mod/feedback';
  let wmeSDK;
  let roadTypeLocalizedNames = {};
  const drivableByRoadType = new Map();
  // Set true while an Auto-apply-to-new-segments pass is running. When set, every
  // autosave path in the script is suppressed, so auto-applied edits stay unsaved.
  let _autoApplyInProgress = false;

  // WME Beta surface type support (DOM-only until WME SDK exposes surface writes).
  const isBeta = window.location.hostname === 'beta.waze.com';
  const SURFACE_TYPES = {
    1: 'Paved',
    2: 'Asphalt',
    3: 'Concrete',
    4: 'Chipseal',
    5: 'Brick',
    6: 'Sett',
    7: 'Cobblestone',
    8: 'Unpaved',
    9: 'Gravel',
    10: 'Dirt',
    11: 'Sand',
  };
  // Excluded: Footpath / Walking Trail (5), Pedestrianised Area / Boardwalk (10), Stairway (16)
  const SURFACE_UNSUPPORTED_ROAD_TYPES = new Set([5, 10, 16]);
  const isSurfaceTypeSupported = (roadType) =>
    roadType != null && !SURFACE_UNSUPPORTED_ROAD_TYPES.has(Number(roadType));
  const isValidSurfaceType = (value) =>
    Number.isInteger(value) && Object.prototype.hasOwnProperty.call(SURFACE_TYPES, value);
  let _applyingSurfaceType = false;

  const roadTypes = [
    { id: 1, name: 'Motorway', value: 3 },
    { id: 2, name: 'Ramp', value: 4 },
    { id: 3, name: 'Major Highway', value: 6 },
    { id: 4, name: 'Minor Highway', value: 7 },
    { id: 5, name: 'Primary Street', value: 2 },
    { id: 6, name: 'Street', value: 1 },
    { id: 7, name: 'Narrow Street', value: 22 },
    { id: 8, name: 'Offroad', value: 8 },
    { id: 9, name: 'Parking Road', value: 20 },
    { id: 10, name: 'Private Road', value: 17 },
    { id: 11, name: 'Ferry', value: 15 },
    { id: 12, name: 'Railway', value: 18 },
    { id: 13, name: 'Runway', value: 19 },
    { id: 14, name: 'Footpath', value: 5 },
    { id: 15, name: 'Pedestrianised Area', value: 10 },
    { id: 16, name: 'Stairway', value: 16 },
  ];
  const defaultOptions = {
    roadType: 1,
    unpaved: false,
    setStreet: false,
    setStreetCity: false,
    setStreetState: false,
    autosave: false,
    setSpeed: 40,
    setLock: false,
    updateSpeed: false,
    copySegmentName: false,
    locks: [
      { id: 1, lock: '5' },
      { id: 2, lock: 'HRCS' },
      { id: 3, lock: '4' },
      { id: 4, lock: '3' },
      { id: 5, lock: '2' },
      { id: 6, lock: '1' },
      { id: 7, lock: '1' },
      { id: 8, lock: '1' },
      { id: 9, lock: '1' },
      { id: 10, lock: '1' },
      { id: 11, lock: '1' },
      { id: 12, lock: '3' },
      { id: 13, lock: '3' },
      { id: 14, lock: '1' },
      { id: 15, lock: '1' },
      { id: 16, lock: '1' },
    ],
    speeds: roadTypes.map((roadType) => ({ id: roadType.id, speed: 40 })),
    copySegmentAttributes: false,
    showSegmentLength: false,
    checkGeometryIssues: false,
    geometryIssueThreshold: 2,
    validateNodeConnection: false,
    connectionCheckRadius: 5,
    enableUTurn: false,
    restrictExceptMotorbike: false,
    updateLanes: false,
    autoApplyToNewSegments: false,
    rememberLastSurfaceType: false,
    lastSurfaceType: null,
    sdkShortcuts: {},
  };

  const locks = [
    { id: 1, value: '1' },
    { id: 2, value: '2' },
    { id: 3, value: '3' },
    { id: 4, value: '4' },
    { id: 5, value: '5' },
    { id: 6, value: '6' },
    { id: 'HRCS', value: 'HRCS' },
  ];

  const UserRankRequiredForGeometryFix = 3; // Minimum user rank required to use the geometry fix feature - only show for L3 and above (rank >= 2 in SDK)

// Prefer the SDK's localized road type name (respects the editor's language setting),
// falling back to our hardcoded label if the lookup isn't available for some reason.
  const roadTypeName = (roadType) => roadTypeLocalizedNames[roadType.value] || roadType.name;

  const log = (message) => {
    if (typeof message === 'string') {
      console.log(`${scriptName}: ` + message);
    } else {
      console.log(`${scriptName}: `, message);
    }
  };

  // ===== WME SDK SHORTCUT FORMAT CONVERSION =====
  // The keyCode <-> key-name <-> shortcut-string tables now live in the shared
  // "WME Key Codes" library (@require above) so every script reads from one
  // source of truth. A local table that misses a key converts it to "no key",
  // which silently unassigns the shortcut; the library returns null for anything
  // it does not understand and covers the raw "modifierMask,keyCode" form WME
  // actually stores.
  const _KC = (typeof WMEKeyCodes !== 'undefined' && WMEKeyCodes)
    || (typeof unsafeWindow !== 'undefined' && unsafeWindow.WMEKeyCodes)
    || null;

  // Which scope the library actually came from — helpful when the same page has
  // several copies of it (e.g. two scripts each shipping their own @require).
  const _KC_SOURCE = !_KC ? null
    : ((typeof WMEKeyCodes !== 'undefined' && WMEKeyCodes === _KC) ? 'global scope' : 'unsafeWindow');

  if (!_KC) {
    console.error(`${scriptName}: WMEKeyCodes library NOT loaded — keyboard shortcuts are disabled. Check the @require URL or reinstall the script.`);
  } else {
    log(`WMEKeyCodes v${_KC.VERSION} loaded from ${_KC_SOURCE} (@require) — shortcut keys are converted by the shared library.`);
    // Prove the loaded copy actually converts. A stale or broken file served from
    // the @require URL would otherwise only surface much later as a shortcut that
    // appears in WME's list but never fires.
    const _kcProbe = _KC.normalize('Ctrl+Up');
    if (_kcProbe.raw === '1,38' && _kcProbe.combo === 'C+\u2191') {
      log('WMEKeyCodes self-check OK: "Ctrl+Up" -> raw "1,38", combo "C+\u2191"');
    } else {
      console.warn(`${scriptName}: WMEKeyCodes self-check FAILED — "Ctrl+Up" gave ${JSON.stringify(_kcProbe)}, expected raw "1,38" / combo "C+↑". The @require URL may be serving an old or broken copy of the library.`);
    }
  }

  // Normalized persistence record: { raw, combo, keys }
  //   raw   "mod,keyCode" — machine form ("1,38").
  //   combo "C+↑"         — display form; also used for duplicate detection.
  //   keys                — the exact string the SDK reported, kept verbatim so
  //         nothing is lost in translation.
  // All three are kept because the spellings are not interchangeable: a letter key
  // binds from its display form, a key with a NAME (Ctrl+Up) needs the numeric form,
  // and the machine form is what WME hands back. _shortcutKeyCandidates() below turns
  // a record into the ordered list of spellings to try.
  const _normalizeShortcut = (value) => (_KC
    ? _KC.normalize(value)
    : { raw: null, combo: null, keys: null });

  // A genuine binding string, i.e. not one of the markers WME uses to mean
  // "no key assigned". Anything else here must never be registered as a key.
  const _isAssignableKeyString = (value) => typeof value === 'string'
    && value.trim() !== ''
    && !/^(-1|none|null|undefined)$/i.test(value.trim());

  // ===== SHORTCUT KEY SPELLINGS WME ACCEPTS =====
  // WME's shortcut parser resolves a plain character ("G"), modifier+character
  // ("A+R") and modifier+keyCode NUMBER ("C+32" = Ctrl+Space) - and nothing else. A
  // key NAME or glyph ("C+↑", "S+PageUp") is stored verbatim, so the shortcut appears
  // in WME Settings, but no key is bound and it never fires.
  // Which spellings to try, and in what order, is the shared library's job: it owns
  // the conversion tables that produced the combo in the first place, so it is the
  // only place where "the combo we saved" and "the string WME will bind" can be kept
  // consistent. Keeping a second copy of that rule here is the drift that caused the
  // Ctrl+Up failure in 2.7.6.0.
  const _shortcutKeyCandidates = (record) => {
    if (_KC && typeof _KC.comboCandidates === 'function') return _KC.comboCandidates(record);
    if (_KC) {
      console.warn(`${scriptName}: WMEKeyCodes v${_KC.VERSION} has no comboCandidates() — update the library, otherwise keys whose display form carries a key name (Ctrl+Up, PageUp, ...) cannot bind. Falling back to the saved spellings.`);
    }
    return [record.combo, record.keys, record.raw].filter(_isAssignableKeyString);
  };

  // ===== LEGACY ACTION ID → SDK SETTINGSKEY MAPPING (for firstCall migration) =====
  const _LEGACY_ACTION_TO_SETTINGSKEY = {
    'WME_EZRoad_Mod_SetStreetNameToNone': 'setStreet',
    'WME_EZRoad_Mod_SetCityAsNone': 'setStreetCity',
    'WME_EZRoad_Mod_AutosaveOnAction': 'autosave',
    'WME_EZRoad_Mod_SetAsUnpaved': 'unpaved',
    'WME_EZRoad_Mod_SetLockLevel': 'setLock',
    'WME_EZRoad_Mod_UpdateSpeedLimits': 'updateSpeed',
    'WME_EZRoad_Mod_EnableUTurn': 'enableUTurn',
    'WME_EZRoad_Mod_AllowNodeUturns': 'AllowNodeUturns',
    'WME_EZRoad_Mod_DisallowNodeUturns': 'DisallowNodeUturns',
    'WME_EZRoad_Mod_ToggleSegmentUturnA': 'ToggleSegmentUturnA',
    'WME_EZRoad_Mod_ToggleSegmentUturnB': 'ToggleSegmentUturnB',
    'WME_EZRoad_Mod_CopyConnectedSegmentName': 'copySegmentName',
    'WME_EZRoad_Mod_CopyConnectedSegmentAttribute': 'copySegmentAttributes',
    'WME_EZRoad_Mod_ShowSegmentLength': 'showSegmentLength',
    'WME_EZRoad_Mod_CheckGeometryIssues': 'checkGeometryIssues',
    'WME_EZRoad_Mod_RestrictMotorbikesOnly': 'restrictExceptMotorbike',
    'WME_EZRoad_Mod_SplitSegment': 'SplitSegment',
    'WME_EZRoad_Mod_UpdateLaneCount': 'updateLanes',
    'WME_EZRoad_Mod_validateNodeConnection': 'validateNodeConnection',
    'WME_EZRoad_Mod_AutoApplyNewSegments': 'autoApplyToNewSegments',
  };

  // ===== SDK SHORTCUT DEFINITIONS (data-driven, no hardcoded keys) =====
  let _sdkShortcutDefs = null; // Built in initScript after roadTypeName is fully ready
  // Session-level set of settingsKeys whose saved key was preserved but could not
  // be assigned (legacy duplicate or external conflict). The poll skips these so
  // it never clobbers the preserved value back to null. Removed when the user
  // reassigns the shortcut in WME Settings → Keyboard Shortcuts.
  const _conflictBlockedKeys = new Set();
  // Session-level map: settingsKey → stale combo that getAllShortcuts() still
  // reports after WME moved that key away (WME SDK bug — originalShortcut was not
  // cleared on conflict resolution prior to SDK v2.377; kept defensively for older
  // production builds). The poll ignores these until the user actually changes them
  // (a different combo), so the stale value is never written back to localStorage.
  const _conflictStaleKeys = new Map();

  function buildSDKShortcutDefs() {
    const defs = [];
    // Road type selection shortcuts
    roadTypes.forEach(function(rt) {
      defs.push({
        id: 'EZRoad_Mod_SelectRoadType_' + rt.id,
        description: 'Selected road type - ' + roadTypeName(rt),
        settingsKey: 'RT_' + rt.id,
        callback: function() {
          var opts = getOptions();
          opts.roadType = rt.value;
          saveOptions(opts);
          $('input[name=\"defaultRoad\"]').each(function() {
            if (parseInt($(this).attr('data-road-value'), 10) === rt.value) {
              $(this).prop('checked', true);
            } else {
              $(this).prop('checked', false);
            }
          });
          if (WazeToastr?.Alerts) {
            WazeToastr.Alerts.success(scriptName, 'Selected road type: <b>' + roadTypeName(rt) + '</b>', false, false, 1500);
          }
        },
      });
    });
    // Quick Update shortcut
    defs.push({
      id: 'EZRoad_Mod_QuickUpdate',
      description: 'Quick Update Segments',
      settingsKey: 'QuickUpdate',
      callback: handleUpdate,
    });
    // Motorcycle restriction shortcut
    defs.push({
      id: 'EZRoad_Mod_MotorcycleOnlyRestriction',
      description: 'Apply Motorbike-Only Restriction',
      settingsKey: 'MotorcycleOnly',
      callback: async function() {
        try {
          const selection = await wmeSDK.Editing.getSelection();
        if (!selection || selection.objectType !== 'segment' || !selection.ids || selection.ids.length === 0) {
          if (WazeToastr?.Alerts) {
            WazeToastr.Alerts.warning(scriptName, 'Please select one or more segments first', false, false, 3000);
          }
          return;
        }
          await applyMotorbikeOnlyRestrictionToSegments(selection.ids, { skipAutosave: false });
        } catch (error) {
          console.error(scriptName + ' Error applying motorbike restriction:', error);
        }
      },
    });
    // Split segment shortcut
    defs.push({
      id: 'EZRoad_Mod_SplitSegment',
      description: 'Split Segment Mode',
      settingsKey: 'SplitSegment',
      callback: toggleSplitMode,
    });
    // Elevation shortcuts (implementation: adjustElevation)
    defs.push({
      id: 'EZRoad_Mod_IncreaseElevation',
      description: 'Increase Elevation',
      settingsKey: 'IncreaseElevation',
      callback: function() { adjustElevation(1); },
    });
    defs.push({
      id: 'EZRoad_Mod_DecreaseElevation',
      description: 'Decrease Elevation',
      settingsKey: 'DecreaseElevation',
      callback: function() { adjustElevation(-1); },
    });
    // ===== FEATURE-TOGGLE SHORTCUTS (migrated from legacy W.accelerators) =====
    defs.push({
      id: 'EZRoad_Mod_SetStreetToNone',
      description: 'Set Street Name to None',
      settingsKey: 'setStreet',
      callback: function() { handleToggle('setStreet', 'Set Street Name to None'); },
    });
    defs.push({
      id: 'EZRoad_Mod_SetCityAsNone',
      description: 'Set City as None',
      settingsKey: 'setStreetCity',
      callback: function() { handleToggle('setStreetCity', 'Set City as None'); },
    });
    defs.push({
      id: 'EZRoad_Mod_AutosaveOnAction',
      description: 'Autosave on Action',
      settingsKey: 'autosave',
      callback: function() { handleToggle('autosave', 'Autosave on Action'); },
    });
    defs.push({
      id: 'EZRoad_Mod_SetAsUnpaved',
      description: 'Set as Unpaved',
      settingsKey: 'unpaved',
      callback: function() { handleToggle('unpaved', 'Set as Unpaved'); },
    });
    defs.push({
      id: 'EZRoad_Mod_SetLockLevel',
      description: 'Set Lock Level',
      settingsKey: 'setLock',
      callback: function() { handleToggle('setLock', 'Set Lock Level'); },
    });
    defs.push({
      id: 'EZRoad_Mod_UpdateSpeedLimits',
      description: 'Update Speed Limits',
      settingsKey: 'updateSpeed',
      callback: function() { handleToggle('updateSpeed', 'Update Speed Limits'); },
    });
    defs.push({
      id: 'EZRoad_Mod_EnableUTurn',
      description: 'Enable U-Turn',
      settingsKey: 'enableUTurn',
      callback: function() { handleToggle('enableUTurn', 'Enable U-Turn'); },
    });
    defs.push({
      id: 'EZRoad_Mod_AllowNodeUturns',
      description: 'Allow All U-Turns at Node',
      settingsKey: 'AllowNodeUturns',
      callback: async function() {
        const selection = await wmeSDK.Editing.getSelection();
        if (selection && selection.objectType === 'node' && selection.ids && selection.ids.length > 0) {
          const result = await switchNodeUturn(selection.ids[0], true);
          if (result.success && WazeToastr?.Alerts) {
            WazeToastr.Alerts.success(scriptName, result.message, false, false, 3000);
          } else if (!result.success && WazeToastr?.Alerts) {
            WazeToastr.Alerts.warning(scriptName, result.message, false, false, 3000);
          }
        } else {
          if (WazeToastr?.Alerts) {
            WazeToastr.Alerts.warning(scriptName, 'Please select a node', false, false, 3000);
          }
        }
      },
    });
    defs.push({
      id: 'EZRoad_Mod_DisallowNodeUturns',
      description: 'Disallow All U-Turns at Node',
      settingsKey: 'DisallowNodeUturns',
      callback: async function() {
        const selection = await wmeSDK.Editing.getSelection();
        if (selection && selection.objectType === 'node' && selection.ids && selection.ids.length > 0) {
          const result = await switchNodeUturn(selection.ids[0], false);
          if (result.success && WazeToastr?.Alerts) {
            WazeToastr.Alerts.success(scriptName, result.message, false, false, 3000);
          } else if (!result.success && WazeToastr?.Alerts) {
            WazeToastr.Alerts.warning(scriptName, result.message, false, false, 3000);
          }
        } else {
          if (WazeToastr?.Alerts) {
            WazeToastr.Alerts.warning(scriptName, 'Please select a node', false, false, 3000);
          }
        }
      },
    });
    defs.push({
      id: 'EZRoad_Mod_ToggleSegmentUturnA',
      description: 'Toggle U-Turn at Segment Direction A',
      settingsKey: 'ToggleSegmentUturnA',
      callback: async function() {
        const selection = await wmeSDK.Editing.getSelection();
        if (selection && selection.objectType === 'segment' && selection.ids && selection.ids.length > 0) {
          const result = await switchSegmentUturn(selection.ids[0], 'A');
          if (result.success && WazeToastr?.Alerts) {
            WazeToastr.Alerts.success(scriptName, result.message, false, false, 3000);
          } else if (!result.success && WazeToastr?.Alerts) {
            WazeToastr.Alerts.warning(scriptName, result.message, false, false, 3000);
          }
        } else {
          if (WazeToastr?.Alerts) {
            WazeToastr.Alerts.warning(scriptName, 'Please select a segment', false, false, 3000);
          }
        }
      },
    });
    defs.push({
      id: 'EZRoad_Mod_ToggleSegmentUturnB',
      description: 'Toggle U-Turn at Segment Direction B',
      settingsKey: 'ToggleSegmentUturnB',
      callback: async function() {
        const selection = await wmeSDK.Editing.getSelection();
        if (selection && selection.objectType === 'segment' && selection.ids && selection.ids.length > 0) {
          const result = await switchSegmentUturn(selection.ids[0], 'B');
          if (result.success && WazeToastr?.Alerts) {
            WazeToastr.Alerts.success(scriptName, result.message, false, false, 3000);
          } else if (!result.success && WazeToastr?.Alerts) {
            WazeToastr.Alerts.warning(scriptName, result.message, false, false, 3000);
          }
        } else {
          if (WazeToastr?.Alerts) {
            WazeToastr.Alerts.warning(scriptName, 'Please select a segment', false, false, 3000);
          }
        }
      },
    });
    defs.push({
      id: 'EZRoad_Mod_CopyConnectedSegmentName',
      description: 'Copy Connected Segment Name',
      settingsKey: 'copySegmentName',
      callback: function() { handleToggle('copySegmentName', 'Copy Connected Segment Name'); },
    });
    defs.push({
      id: 'EZRoad_Mod_CopyConnectedSegmentAttribute',
      description: 'Copy Connected Segment Attribute',
      settingsKey: 'copySegmentAttributes',
      callback: function() { handleToggle('copySegmentAttributes', 'Copy Connected Segment Attribute'); },
    });
    defs.push({
      id: 'EZRoad_Mod_ShowSegmentLength',
      description: 'Show Segment Length <=20m',
      settingsKey: 'showSegmentLength',
      callback: function() { handleToggle('showSegmentLength', 'Show Segment Length <=20m'); },
    });
    defs.push({
      id: 'EZRoad_Mod_CheckGeometryIssues',
      description: 'Check Geometry Issues',
      settingsKey: 'checkGeometryIssues',
      callback: function() { handleToggle('checkGeometryIssues', 'Check Geometry Issues'); },
    });
    defs.push({
      id: 'EZRoad_Mod_RestrictMotorbikesOnly',
      description: 'Toggle Restrict Except Motorbike',
      settingsKey: 'restrictExceptMotorbike',
      callback: function() { handleToggle('restrictExceptMotorbike', 'Restrict Except Motorbike'); },
    });
    defs.push({
      id: 'EZRoad_Mod_UpdateLaneCount',
      description: 'Enable Road Width (No of Lanes) buttons',
      settingsKey: 'updateLanes',
      callback: function() { handleToggle('updateLanes', 'Enable Road Width (No of Lanes) buttons'); },
    });
    defs.push({
      id: 'EZRoad_Mod_ValidateNodeConnection',
      description: 'Validate Node Connection',
      settingsKey: 'validateNodeConnection',
      callback: function() { handleToggle('validateNodeConnection', 'Validate Node Connection'); },
    });
    defs.push({
      id: 'EZRoad_Mod_AutoApplyNewSegments',
      description: 'Auto-apply to new segments',
      settingsKey: 'autoApplyToNewSegments',
      callback: function() { handleToggle('autoApplyToNewSegments', 'Auto-apply to new segments'); },
    });
    return defs;
  }

  unsafeWindow.SDK_INITIALIZED.then(initScript);

  async function initScript() {
    wmeSDK = getWmeSdk({
      scriptId: 'wme-ez-roads-mod',
      scriptName: 'EZ Roads Mod',
      mode: 'async',
    });
      try {
      const sdkRoadTypes = await wmeSDK.DataModel.Segments.getRoadTypes();
      sdkRoadTypes.forEach((rt) => {
            roadTypeLocalizedNames[rt.id] = rt.localizedName || rt.name;
        });
    } catch (e) {
        log(`Could not load localized road type names: ${e}`);
    }

    // Pre-populate roadType drivability lookup so isNonDrivableType() remains synchronous
    await Promise.all(
      roadTypes.map(async (rt) => {
        try {
          const isDrivable = await wmeSDK.DataModel.Segments.isRoadTypeDrivable({ roadType: rt.value });
          drivableByRoadType.set(rt.value, isDrivable);
        } catch (e) {
          // Fallback list in isNonDrivableType handles any missing entries
        }
      })
    );

    // Build SDK shortcut definitions (after roadTypeLocalizedNames is ready)
    _sdkShortcutDefs = buildSDKShortcutDefs();

    // Migrate old shortcutKey to new sdkShortcuts format
    const currentOpts = getOptions();
    if (currentOpts.sdkShortcuts && !currentOpts.sdkShortcuts.QuickUpdate && currentOpts.shortcutKey) {
      currentOpts.sdkShortcuts.QuickUpdate = _normalizeShortcut(currentOpts.shortcutKey);
      delete currentOpts.shortcutKey;
      saveOptions(currentOpts);
    }

    // ===== firstCall: Migrate legacy W.accelerators shortcut keys to SDK sdkShortcuts =====
    // Reads localStorage[scriptName + 'KBS'] (array of { shortcutString: actionId }),
    // maps each legacy action ID to the SDK settingsKey, and stores the normalized key.
    // Runs only once per page load; deletes legacy key afterward.
    (function migrateLegacyShortcuts() {
      const legacyKey = scriptName + 'KBS';
      var legacyRaw;
      try {
        legacyRaw = JSON.parse(localStorage.getItem(legacyKey));
        if (!Array.isArray(legacyRaw)) return;
      } catch (e) {
        return; // No legacy data or parse error — skip
      }

      var opts = getOptions();
      if (!opts.sdkShortcuts) opts.sdkShortcuts = {};
      var migrated = false;

      for (var i = 0; i < legacyRaw.length; i++) {
        var entry = legacyRaw[i];
        // Each entry is { shortcutString: actionId }
        var keys = Object.keys(entry);
        if (keys.length === 0) continue;
        var shortcutString = keys[0]; // e.g. "A+82" or "-1"
        var actionId = entry[shortcutString];
        var settingsKey = _LEGACY_ACTION_TO_SETTINGSKEY[actionId];
        if (!settingsKey) continue; // Unknown action — skip

        // Skip entries with no key assigned ("-1" or null)
        if (!shortcutString || shortcutString === '-1' || shortcutString === 'None') continue;

        // Skip if this settingsKey already has a non-null combo in new format
        if (opts.sdkShortcuts[settingsKey] && opts.sdkShortcuts[settingsKey].combo !== null) continue;

        // Old W.accelerators format stores bare keycodes (e.g. "49" for the '1'
        // key, "8" for Backspace) with no modifier prefix. Pre-convert them to
        // "mod,key" raw format so single-digit legacy keycodes (Backspace "8",
        // Tab "9") are NOT mistaken for the digit CHARACTERS "8"/"9".
        var legacyShortcut = shortcutString;
        if (legacyShortcut !== '-1' && legacyShortcut !== 'None' && legacyShortcut !== '' &&
            /^\d+$/.test(legacyShortcut) && legacyShortcut.indexOf(',') === -1) {
          legacyShortcut = '0,' + legacyShortcut;
        }
        opts.sdkShortcuts[settingsKey] = _normalizeShortcut(legacyShortcut);
        migrated = true;
        log(`Migrated legacy shortcut "${actionId}" (${shortcutString}) → ${settingsKey}: ${opts.sdkShortcuts[settingsKey].combo}`);
      }

      if (migrated) {
        saveOptions(opts);
        localStorage.removeItem(legacyKey);
        log(`Legacy shortcut migration complete. Removed legacy key "${legacyKey}".`);
      }
    })();

    WME_EZRoads_Mod_bootstrap();
  }

  const getCurrentCountry = async () => {
    return await wmeSDK.DataModel.Countries.getTopCountry();
  };

  const getTopCity = async () => {
    return await wmeSDK.DataModel.Cities.getTopCity();
  };

  const getOrCreateEmptyCity = async () => {
    const cities = await wmeSDK.DataModel.Cities.getAll();
    const existing = cities.find((c) => c.isEmpty);
    if (existing) return existing;
    return await wmeSDK.DataModel.Cities.addCity({ cityName: '' });
  };

  async function safeAutosave(label = 'Action') {
    if (_autoApplyInProgress || !getOptions()?.autosave) return false;
    try {
      const canEdit = await wmeSDK.Editing.isEditingAllowed();
      const unsaved = await wmeSDK.Editing.getUnsavedChangesCount();
      if (!canEdit || unsaved <= 0) {
        log(`[${label}] Autosave skipped (isEditingAllowed=${canEdit}, unsavedChanges=${unsaved})`);
        return false;
      }
      await wmeSDK.Editing.save();
      log(`[${label}] Autosave completed.`);
      return true;
    } catch (e) {
      log(`[${label}] Autosave skipped/failed: ${e.message || e}`);
      return false;
    }
  }

  // --- NEW: Helper to get all connected segment IDs ---
  async function getConnectedSegmentIDs(segmentId) {
    // Returns unique IDs of all segments connected to the given segment
    const [fwdSegs, revSegs] = await Promise.all([
      wmeSDK.DataModel.Segments.getConnectedSegments({ segmentId, reverseDirection: false }),
      wmeSDK.DataModel.Segments.getConnectedSegments({ segmentId, reverseDirection: true }),
    ]);
    const ids = [...fwdSegs, ...revSegs].map((segment) => segment.id);
    // Remove duplicates
    return [...new Set(ids)];
  }

  // --- NEW: Helper to get the first connected segment's address (recursively) ---
  async function getFirstConnectedSegmentAddress(segmentId) {
    const nonMatches = [];
    const segmentIDsToSearch = [segmentId];
    const hasValidCity = async (id) => {
      try {
        const addr = await wmeSDK.DataModel.Segments.getAddress({ segmentId: id });
      // Check if address has a city and the city is not empty
      if (addr && addr.city && addr.city.id) {
          const city = await wmeSDK.DataModel.Cities.getById({ cityId: addr.city.id });
          // Ensure city object is fully loaded with name property
          return Boolean(city && !city.isEmpty && city.name !== undefined);
        }
      } catch (e) {
        log(`Error checking city for segment ${id}: ${e}`);
      }
      return false;
    };
    while (segmentIDsToSearch.length > 0) {
      const startSegmentID = segmentIDsToSearch.pop();
      const connectedSegmentIDs = await getConnectedSegmentIDs(startSegmentID);
      log(`Checking connected segments for segment ${startSegmentID}: ${connectedSegmentIDs.join(', ')}`);

      let hasValidCitySegmentId = null;
      for (const candId of connectedSegmentIDs) {
        if (await hasValidCity(candId)) {
          hasValidCitySegmentId = candId;
          break;
        }
      }
      if (hasValidCitySegmentId) {
        const addr = await wmeSDK.DataModel.Segments.getAddress({ segmentId: hasValidCitySegmentId });
        log(`Found valid city in connected segment ${hasValidCitySegmentId}`);
        return addr;
      }
      nonMatches.push(startSegmentID);
      connectedSegmentIDs.forEach((segmentID) => {
        if (!nonMatches.includes(segmentID) && !segmentIDsToSearch.includes(segmentID)) {
          segmentIDsToSearch.push(segmentID);
        }
      });
    }
    log('No valid city found in any connected segments');
    return null;
  }

  // --- Helper to get the direction value from a segment for copying ---
  function getDirectionFromSegment(segment) {
    if (!segment) return null;
    if (segment.isTwoWay) return 'TWO_WAY';
    if (segment.isAtoB) return 'A_TO_B';
    if (segment.isBtoA) return 'B_TO_A';
    return null;
  }

  // ===== Motorcycle-Only Restriction (WME SDK) =====
  // The beta WME SDK (v2.367+) natively supports segment restrictions through
  // updateSegment({ segmentId, restrictions }). This replaces the old 7-step
  // DOM-automation approach (the SDK did not expose this API when that was written).
  //
  // SDK string enums used below (module-level exports, not on the wmeSDK instance):
  //   UpdateableRestrictionType             -> 'BLOCKED' | 'FREE' | 'TOLL'
  //   RestrictionSegmentDirection           -> 'BOTH' | 'FWD' | 'REV'
  //   UpdateableRestrictionSegmentLaneScope -> 'LEFT_LANE' | 'MIDDLE_LANE' | 'RIGHT_LANE' | 'WHOLE_SEGMENT'
  //   AddableVehicleType                    -> 'EV' | 'MOTORCYCLE' | 'PRIVATE' | 'PUBLIC_TRANSPORTATION' | 'TAXI'
  const ADDABLE_VEHICLE_TYPES = ['EV', 'MOTORCYCLE', 'PRIVATE', 'PUBLIC_TRANSPORTATION', 'TAXI'];
  const UPDATEABLE_RESTRICTION_TYPES = ['BLOCKED', 'FREE', 'TOLL'];
  const UPDATEABLE_LANE_SCOPES = ['LEFT_LANE', 'MIDDLE_LANE', 'RIGHT_LANE', 'WHOLE_SEGMENT'];

  // Converts a read-model SegmentRestriction into the update-model SegmentRestrictionData
  // shape accepted by updateSegment. Existing restrictions that rely on non-addable vehicle
  // types (e.g. BUS, TRUCK) or non-updateable restriction types (e.g. DIFFICULT) cannot be
  // round-tripped through the SDK, so they are dropped and counted for a warning.
  function toAddableSegmentRestriction(existing) {
    try {
      if (!existing || typeof existing !== 'object') return null;
      if (!UPDATEABLE_RESTRICTION_TYPES.includes(existing.defaultType)) return null;

      const vehicleRules = {};
      const sourceRules = existing.vehicleRules || existing.driveProfiles || {};
      Object.keys(sourceRules).forEach((type) => {
        if (!UPDATEABLE_RESTRICTION_TYPES.includes(type)) return;
        const rules = sourceRules[type];
        if (!Array.isArray(rules) || rules.length === 0) return;
        const converted = rules
          .map((rule) => ({
            vehicleTypes: (rule.vehicleTypes || []).filter((vt) => ADDABLE_VEHICLE_TYPES.includes(vt)),
            minPassengers:
              typeof rule.minPassengers === 'number'
                ? rule.minPassengers
                : typeof rule.numPassengers === 'number'
                  ? rule.numPassengers
                  : 0,
            subscriptions: Array.isArray(rule.subscriptions) ? rule.subscriptions : [],
            licensePlateRule: rule.licensePlateRule || rule.licensePlateNumber || null,
          }))
          .filter((rule) => rule.vehicleTypes.length > 0);
        if (converted.length > 0) vehicleRules[type] = converted;
      });

      if (Object.keys(vehicleRules).length === 0) return null;

      const rawScope = existing.laneScope || existing.disposition;
      const laneScope = UPDATEABLE_LANE_SCOPES.includes(rawScope) ? rawScope : 'WHOLE_SEGMENT';

      const result = {
        defaultType: existing.defaultType,
        description: existing.description || null,
        direction: existing.direction || 'BOTH',
        laneScope,
        laneType: existing.laneType || null,
        vehicleRules,
      };

      if (Array.isArray(existing.timeFrames) && existing.timeFrames.length > 0) {
        result.timeFrames = existing.timeFrames.map((tf) => {
          const { daysOfMonth, ...restTf } = tf || {};
          return restTf;
        });
      }

      return result;
    } catch (e) {
      return null;
    }
  }

  function isIdenticalMotorcycleOnlyRule(rule) {
    if (!rule || rule.defaultType !== 'BLOCKED') return false;
    if (rule.direction !== 'BOTH' || rule.laneScope !== 'WHOLE_SEGMENT' || rule.laneType !== null) return false;
    if (Array.isArray(rule.timeFrames) && rule.timeFrames.length > 0) return false;
    const keys = Object.keys(rule.vehicleRules || {});
    if (keys.length !== 1 || keys[0] !== 'FREE') return false;
    const freeRules = rule.vehicleRules.FREE;
    if (!Array.isArray(freeRules) || freeRules.length !== 1) return false;
    const r = freeRules[0];
    return (
      Array.isArray(r.vehicleTypes) &&
      r.vehicleTypes.length === 1 &&
      r.vehicleTypes[0] === 'MOTORCYCLE' &&
      !r.minPassengers &&
      (!r.subscriptions || r.subscriptions.length === 0) &&
      !r.licensePlateRule
    );
  }

  // --- Helper to apply a motorcycle-only restriction to a single segment via the WME SDK ---
  async function applyMotorbikeOnlyRestriction(segmentId, { skipAutosave = false, quiet = false } = {}) {
    /**
     * Applies a restriction that allows ONLY motorcycles on a segment.
     *
     * Resolves: true | 'not_supported type' | 'no_permission' | false
     */
    try {
      if (!(await wmeSDK.Editing.isEditingAllowed())) {
        if (!quiet && WazeToastr?.Alerts) {
          WazeToastr.Alerts.warning(`${scriptName}`, 'Editing is not currently allowed.', false, false, 4000);
        }
        return 'no_permission';
      }

      const segment = await wmeSDK.DataModel.Segments.getById({ segmentId });
      if (!segment || segment.isDrivable === false || isNonDrivableType(segment.roadType)) {
        const rtLabel = segment ? roadTypeName(roadTypes.find((rt) => rt.value === segment.roadType) || { value: segment.roadType, name: 'Unknown' }) : 'N/A';
        log(`Segment ${segmentId} not found or non-drivable type ${rtLabel} (${segment?.roadType || 'N/A'}), cannot apply motorbike restriction`);
        if (!quiet && WazeToastr?.Alerts) {
          WazeToastr.Alerts.warning(`${scriptName}`, `Segment not found or "${rtLabel}" is not a supported drivable type; cannot apply motorbike restriction.`, false, false, 5000);
        }
        return 'not_supported type';
        }

        // Gate: only attempt the update if the current user may edit this segment's properties.
      if (!(await wmeSDK.DataModel.Segments.hasPermissions({ segmentId, permission: 'EDIT_PROPERTIES' }))) {
          log(`Segment ${segmentId} does not grant EDIT_PROPERTIES permission; skipping restriction update`);
        if (!quiet && WazeToastr?.Alerts) {
          WazeToastr.Alerts.warning(`${scriptName}`, `You do not have permission to edit properties on segment ${segmentId}. Motorbike-only restriction was NOT applied.`, false, false, 5000);
        }
        return 'no_permission';
        }

        log(`Applying motorbike-only restriction to segment ${segmentId} via WME SDK`);

        const motorcycleOnlyRestriction = {
          defaultType: 'BLOCKED',
          description: null,
          direction: 'BOTH',
          laneScope: 'WHOLE_SEGMENT',
          laneType: null,
          vehicleRules: {
            FREE: [
              {
                vehicleTypes: ['MOTORCYCLE'],
                minPassengers: 0,
                subscriptions: [],
                licensePlateRule: null,
              },
            ],
          },
        };

      // Preserve existing restrictions (best-effort conversion), avoiding duplicate rules.
        const preserved = [];
        let dropped = 0;
        (segment.restrictions || []).forEach((existing) => {
          const converted = toAddableSegmentRestriction(existing);
          if (converted) {
          if (!isIdenticalMotorcycleOnlyRule(converted)) {
            preserved.push(converted);
          }
          } else {
            dropped++;
          }
        });
        const mergedRestrictions = [...preserved, motorcycleOnlyRestriction];

        try {
        await wmeSDK.DataModel.Segments.updateSegment({
          segmentId,
            restrictions: mergedRestrictions,
          });
        } catch (updateError) {
          log(`Error applying restriction via updateSegment for segment ${segmentId}: ${updateError}`);
        return false;
      }

      if (!skipAutosave) {
        await safeAutosave('Motorbike Restriction');
        }

        if (dropped > 0) {
          log(`Preserved ${preserved.length} existing restriction(s); dropped ${dropped} that the SDK cannot round-trip`);
        if (WazeToastr?.Alerts) {
          WazeToastr.Alerts.warning(`${scriptName}`, `Motorbike-only restriction applied on segment ${segmentId}. ${dropped} existing restriction(s) could not be preserved via the SDK and were removed.`, false, false, 5000);
        }
        }

        log(`Motorbike-only restriction applied to segment ${segmentId} via SDK`);
      return true;
      } catch (error) {
        log(`Error in applyMotorbikeOnlyRestriction: ${error}`);
      return false;
    }
  }

  // --- Helper to apply motorbike-only restriction across all selected segments ---
  async function applyMotorbikeOnlyRestrictionToSegments(segmentIds, { skipAutosave = false } = {}) {
    if (!segmentIds || segmentIds.length === 0) return false;
    if (!(await wmeSDK.Editing.isEditingAllowed())) {
      if (WazeToastr?.Alerts) {
        WazeToastr.Alerts.warning(`${scriptName}`, 'Editing is not currently allowed.', false, false, 4000);
      }
      return false;
    }

    let applied = 0;
    let noPerm = 0;
    let unsupported = 0;
    let failed = 0;
    const quiet = segmentIds.length > 1;

    for (const segId of segmentIds) {
      const res = await applyMotorbikeOnlyRestriction(segId, { skipAutosave: true, quiet });
      if (res === true) applied++;
      else if (res === 'no_permission') noPerm++;
      else if (res === 'not_supported type') unsupported++;
      else failed++;
    }

    if (applied > 0 && !skipAutosave) {
      await safeAutosave('Motorbike Restriction');
    }

    if (applied === segmentIds.length) {
      if (WazeToastr?.Alerts) {
        WazeToastr.Alerts.success(`${scriptName}`, `Motorbike-only restriction applied to ${applied} segment(s) \u2713`, false, false, 3000);
      }
    } else if (applied > 0) {
      const skippedNotes = [];
      if (noPerm > 0) skippedNotes.push(`${noPerm} no permission`);
      if (unsupported > 0) skippedNotes.push(`${unsupported} unsupported type`);
      if (failed > 0) skippedNotes.push(`${failed} failed`);
      if (WazeToastr?.Alerts) {
        WazeToastr.Alerts.warning(`${scriptName}`, `Motorbike-only restriction applied to ${applied}/${segmentIds.length} segment(s) (${skippedNotes.join(', ')}).`, false, false, 5000);
      }
    } else if (quiet && WazeToastr?.Alerts) {
      // Single-segment warnings were already shown when !quiet
      const reason = noPerm === segmentIds.length
        ? 'no edit permission on selected segments'
        : unsupported === segmentIds.length
          ? 'selected segments are not supported drivable types'
          : 'could not be applied via the WME SDK';
      WazeToastr.Alerts.warning(`${scriptName}`, `Motorbike-only restriction skipped (${reason}).`, false, false, 5000);
    }

    return applied > 0;
  }

  // ===== Elevation Adjust Shortcuts =====
  // WME elevation levels run from -9 (deepest) through 0 (ground) to +9 (top level).
  // The SDK exposes the value as Segment.elevationLevel (null | number, null = ground)
  // and applies changes through Segments.updateSegment({ segmentId, elevationLevel }).
  const ELEVATION_MIN = -9;
  const ELEVATION_MAX = 9;

  // WME labels level 0 as "Ground" (the default surface); every other level is
  // shown as its signed number (-9 ... +9).
  const elevationLabel = (level) => (level === 0 ? 'Ground' : String(level));

  /**
   * Steps the elevation level of every selected segment by one level, clamped to the
   * editor's -9 ... +9 range.
   *
   * The stored level is read back after the write so the notification reports what WME
   * actually applied. Segments already sitting on the requested limit are reported as
   * such rather than being written as a no-op edit, and segments the SDK refuses
   * (locked above the user's rank, deleted, etc.) are counted separately.
   *
   * @param {number} delta - +1 to raise one level, -1 to lower one level.
   */
  async function adjustElevation(delta) {
    const selection = await wmeSDK.Editing.getSelection();
    if (selection?.objectType !== 'segment' || !selection.ids?.length) {
      if (WazeToastr?.Alerts) {
        WazeToastr.Alerts.warning(scriptName, 'Please select one or more segments first', false, false, 3000);
      }
      return;
    }

    if (!(await wmeSDK.Editing.isEditingAllowed())) {
      if (WazeToastr?.Alerts) {
        WazeToastr.Alerts.warning(scriptName, 'Editing is not currently allowed.', false, false, 3000);
      }
      return;
    }

    const raising = delta > 0;
    const appliedLevels = [];
    let atLimit = 0;
    let failed = 0;

    for (const segmentId of selection.ids) {
      const segment = await wmeSDK.DataModel.Segments.getById({ segmentId });
      if (!segment) {
        failed++;
        continue;
      }

      const from = typeof segment.elevationLevel === 'number' ? segment.elevationLevel : 0;
      const to = Math.max(ELEVATION_MIN, Math.min(ELEVATION_MAX, from + delta));

      // Already on the limit: nothing to change, and no reason to record an edit.
      if (to === from) {
        atLimit++;
        continue;
      }

      try {
        await wmeSDK.DataModel.Segments.updateSegment({ segmentId, elevationLevel: to });

        // Read back: only trust the level the data model actually holds.
        const stored = await wmeSDK.DataModel.Segments.getById({ segmentId });
        appliedLevels.push(typeof stored?.elevationLevel === 'number' ? stored.elevationLevel : to);
      } catch (error) {
        failed++;
        log(`[Elevation] Segment ${segmentId}: ${from} -> ${to} rejected (${error})`);
      }
    }

    const verb = raising ? 'increased' : 'decreased';
    const limit = raising ? ELEVATION_MAX : ELEVATION_MIN;

    if (appliedLevels.length === 0) {
      const reason = atLimit === selection.ids.length
        ? `already at the ${raising ? 'maximum' : 'minimum'} elevation (${limit})`
        : 'segment not editable';
      if (WazeToastr?.Alerts) {
        WazeToastr.Alerts.warning(scriptName, `Elevation not ${verb} \u2014 ${reason}.`, false, false, 4000);
      }
      log(`[Elevation] Nothing applied (${selection.ids.length} selected; ${atLimit} at limit, ${failed} failed)`);
      return;
    }

    const levels = [...new Set(appliedLevels)];
    const levelSuffix = levels.length === 1 ? ` to ${elevationLabel(levels[0])}` : '';
    const notes = [];
    if (atLimit > 0) notes.push(`${atLimit} already at the ${raising ? 'maximum' : 'minimum'}`);
    if (failed > 0) notes.push(`${failed} not editable`);

    const summary = `Elevation ${verb}${levelSuffix} for ${appliedLevels.length} segment(s)`
      + (notes.length > 0 ? ` (${notes.join(', ')})` : ' \u2713');

    if (notes.length > 0) {
      if (WazeToastr?.Alerts) WazeToastr.Alerts.warning(scriptName, summary, false, false, 4000);
    } else if (WazeToastr?.Alerts) {
      WazeToastr.Alerts.success(scriptName, summary, false, false, 3000);
    }
    log(`[Elevation] ${summary}`);

    await safeAutosave('Elevation');
  }

  const saveOptions = (options) => {
    window.localStorage.setItem('WME_EZRoads_Mod_Options', JSON.stringify(options));
    // Note: We don't clear current preset here, we check for modifications instead
  };

  const getOptions = () => {
    let savedOptions = {};
    try {
      savedOptions = JSON.parse(window.localStorage.getItem('WME_EZRoads_Mod_Options')) || {};
    } catch (e) {
      log(`Failed to parse saved options from localStorage, falling back to defaults: ${e}`);
      savedOptions = {};
    }
    // Deep merge for locks and speeds arrays
    const mergeById = (defaults, saved, key) => {
      if (!Array.isArray(defaults)) return defaults;
      if (!Array.isArray(saved)) return defaults;
      return defaults.map((def) => {
        const found = saved.find((s) => s.id === def.id);
        return found ? { ...def, ...found } : def;
      });
    };
    const mergedLocks = mergeById(
      defaultOptions.locks,
      (savedOptions.locks || []).map((l) => ({ ...l, lock: String(l.lock) })),
      'locks'
    );
    const mergedSpeeds = mergeById(defaultOptions.speeds, savedOptions.speeds || [], 'speeds');
    return {
      ...defaultOptions,
      ...savedOptions,
      locks: mergedLocks,
      speeds: mergedSpeeds,
    };
  };

  const saveCustomPreset = (presetName) => {
    const options = getOptions();
    const presets = getCustomPresets();
    presets[presetName] = {
      locks: options.locks,
      speeds: options.speeds,
      savedAt: new Date().toISOString(),
    };
    window.localStorage.setItem('WME_EZRoads_Mod_CustomPresets', JSON.stringify(presets));
    // If we're saving the current preset, it's now in sync
    const currentPreset = getCurrentPresetName();
    if (currentPreset === presetName) {
      setCurrentPresetName(presetName); // Refresh to confirm it's current
    }
    return true;
  };

  const loadCustomPreset = (presetName) => {
    const presets = getCustomPresets();
    if (!presets[presetName]) return false;
    const options = getOptions();
    options.locks = presets[presetName].locks;
    options.speeds = presets[presetName].speeds;
    saveOptions(options);
    setCurrentPresetName(presetName);
    return true;
  };

  const deleteCustomPreset = (presetName) => {
    const presets = getCustomPresets();
    if (!presets[presetName]) return false;
    delete presets[presetName];
    window.localStorage.setItem('WME_EZRoads_Mod_CustomPresets', JSON.stringify(presets));
    // Clear current preset if we're deleting it
    if (getCurrentPresetName() === presetName) {
      setCurrentPresetName(null);
    }
    return true;
  };

  const getCustomPresets = () => {
    try {
      return JSON.parse(window.localStorage.getItem('WME_EZRoads_Mod_CustomPresets')) || {};
    } catch (e) {
      log(`Failed to parse custom presets from localStorage: ${e}`);
      return {};
    }
  };

  const getCurrentPresetName = () => {
    return window.localStorage.getItem('WME_EZRoads_Mod_CurrentPreset') || null;
  };

  const setCurrentPresetName = (presetName) => {
    if (presetName) {
      window.localStorage.setItem('WME_EZRoads_Mod_CurrentPreset', presetName);
    } else {
      window.localStorage.removeItem('WME_EZRoads_Mod_CurrentPreset');
    }
  };

  const isCurrentPresetModified = () => {
    const currentPresetName = getCurrentPresetName();
    if (!currentPresetName) return false;

    const presets = getCustomPresets();
    const preset = presets[currentPresetName];
    if (!preset) {
      setCurrentPresetName(null);
      return false;
    }

    const currentOptions = getOptions();
    // Compare locks and speeds
    const locksMatch = JSON.stringify(currentOptions.locks) === JSON.stringify(preset.locks);
    const speedsMatch = JSON.stringify(currentOptions.speeds) === JSON.stringify(preset.speeds);

    return !(locksMatch && speedsMatch);
  };

  // Helper function to handle toggle logic
  function handleToggle(optionKey, featureName) {
    const options = getOptions();
    options[optionKey] = !options[optionKey];
    saveOptions(options);
    
    // Update checkbox in DOM
    const checkboxId = optionKey;
    const $checkbox = $(`#${checkboxId}`);
    
    if ($checkbox.length > 0) {
      $checkbox.prop('checked', options[optionKey]);
      
      // Trigger the same logic that would be triggered by manual checkbox click
      // Mutually exclusive logic for setStreet and copySegmentName
      if (optionKey === 'setStreet' && options[optionKey]) {
        $('#copySegmentName').prop('checked', false);
        saveOptions({ ...getOptions(), copySegmentName: false });
      }
      if (optionKey === 'copySegmentName' && options[optionKey]) {
        $('#setStreet').prop('checked', false);
        saveOptions({ ...getOptions(), setStreet: false });
      }
      
      // Mutual exclusion logic for copySegmentAttributes
      if (optionKey === 'copySegmentAttributes') {
        if (options[optionKey]) {
          // Uncheck all other checkboxes except autosave, showSegmentLength, checkGeometryIssues, validateNodeConnection, restrictExceptMotorbike
          $('.ezroadsmod-other-checkbox').each(function () {
            $(this).prop('checked', false);
          });
          const newOpts = getOptions();
          newOpts.setStreet = false;
          newOpts.setStreetCity = false;
          newOpts.unpaved = false;
          newOpts.setLock = false;
          newOpts.updateSpeed = false;
          newOpts.enableUTurn = false;
          newOpts.copySegmentName = false;
          newOpts.copySegmentAttributes = true;
          saveOptions(newOpts);
        }
      } else if (optionKey !== 'autosave' && optionKey !== 'showSegmentLength' && optionKey !== 'checkGeometryIssues' && optionKey !== 'validateNodeConnection' && optionKey !== 'restrictExceptMotorbike' && optionKey !== 'autoApplyToNewSegments' && optionKey !== 'rememberLastSurfaceType') {
        // If any other checkbox (except autosave, showSegmentLength, checkGeometryIssues, validateNodeConnection, restrictExceptMotorbike, autoApplyToNewSegments, rememberLastSurfaceType) is checked, uncheck copySegmentAttributes
        if (options[optionKey]) {
          $('#copySegmentAttributes').prop('checked', false);
          const newOpts = getOptions();
          newOpts.copySegmentAttributes = false;
          saveOptions(newOpts);
        }
      }
      
      // Sync lock/speed controls & option group counts when toggled via shortcut
      if (optionKey === 'setLock') {
        $('.road-lock-level').prop('disabled', !options[optionKey]);
      }
      if (optionKey === 'updateSpeed') {
        $('.road-speed').prop('disabled', !options[optionKey]);
      }
      if (typeof window._ezroadRefreshCounts === 'function') {
        window._ezroadRefreshCounts();
      }
      
      // Handle Segment Length / Geometry Check / Segment Connection toggle
      if (optionKey === 'showSegmentLength' || optionKey === 'checkGeometryIssues' || optionKey === 'validateNodeConnection' || optionKey === 'copySegmentAttributes') {
        if (typeof handleSegmentLengthToggle === 'function') {
          handleSegmentLengthToggle();
        }
      }
    }
    
    // Show notification
    if (WazeToastr?.Alerts) {
      const status = options[optionKey] ? 'Enabled' : 'Disabled';
      WazeToastr.Alerts.info(`${scriptName}`, `${featureName}: ${status}`, false, false, 2000);
    }
    console.log(`[${scriptName}] [${featureName}] Toggled to: ${options[optionKey]}`);
  }

  // ===== WME Beta Surface Type Helpers (DOM-only, gated by isBeta) =====
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  function updateSurfaceTypeVisuals() {
    if (!isBeta) return;
    const surfaceControl = document.querySelector('#edit-panel [data-testid="segment-surface-control"]');
    if (!surfaceControl) return;

    const options = getOptions();
    const activeSurface =
      options.rememberLastSurfaceType && isValidSurfaceType(options.lastSurfaceType)
        ? options.lastSurfaceType
        : null;

    surfaceControl.querySelectorAll('.ezroad-surface-remembered').forEach((el) => {
      el.classList.remove('ezroad-surface-remembered');
    });

    // Clear previous non-compact shadow-DOM option highlights
    surfaceControl.querySelectorAll('wz-select[data-testid="segment-surface-select"] wz-option').forEach((opt) => {
      const menuItem = opt.shadowRoot?.querySelector('.wz-menu-item');
      if (menuItem && menuItem.dataset.ezroadRemembered === 'true') {
        menuItem.style.boxShadow = menuItem.dataset.ezroadOrigBoxShadow || '';
        menuItem.style.fontWeight = menuItem.dataset.ezroadOrigFontWeight || '';
        delete menuItem.dataset.ezroadRemembered;
        delete menuItem.dataset.ezroadOrigBoxShadow;
        delete menuItem.dataset.ezroadOrigFontWeight;
      }
    });

    const labelRow =
      surfaceControl.querySelector('[data-testid="segment-surface-info"]')?.parentElement ||
      surfaceControl.firstElementChild;
    let badge = surfaceControl.querySelector('#ezroad-last-surface-badge');

    if (activeSurface === null) {
      if (badge) badge.style.display = 'none';
      return;
    }

    const surfaceLabel = SURFACE_TYPES[activeSurface];
    if (labelRow) {
      labelRow.classList.add('ezroad-surface-label-row');
      if (!badge) {
        badge = document.createElement('span');
        badge.id = 'ezroad-last-surface-badge';
        badge.className = 'ezroad-surface-badge';
        labelRow.appendChild(badge);
      }
      badge.textContent = `Auto: ${surfaceLabel}`;
      badge.title = `EZRoad remembered surface type: ${surfaceLabel} (applied on Quick Update, road-type chip click, or new segments)`;
      badge.style.display = 'inline-flex';
    }

    const chipSelect = surfaceControl.querySelector('wz-chip-select');
    if (chipSelect) {
      const chip = chipSelect.querySelector(`wz-checkable-chip[value="${activeSurface}"]`);
      if (chip) chip.classList.add('ezroad-surface-remembered');
    }

    const selectEl = surfaceControl.querySelector('wz-select[data-testid="segment-surface-select"]');
    if (selectEl) {
      const optionEl = selectEl.querySelector(`wz-option[value="${activeSurface}"]`);
      if (optionEl) {
        optionEl.classList.add('ezroad-surface-remembered');
        const menuItem = optionEl.shadowRoot?.querySelector('.wz-menu-item');
        if (menuItem) {
          if (menuItem.dataset.ezroadRemembered !== 'true') {
            menuItem.dataset.ezroadOrigBoxShadow = menuItem.style.boxShadow || '';
            menuItem.dataset.ezroadOrigFontWeight = menuItem.style.fontWeight || '';
          }
          menuItem.dataset.ezroadRemembered = 'true';
          menuItem.style.boxShadow = 'inset 3px 0 0 var(--primary, #0073e6)';
          menuItem.style.fontWeight = '700';
        }
      }
    }
  }

  function saveLastSurfaceType(surfaceValue) {
    if (!isBeta || !isValidSurfaceType(surfaceValue)) return;
    const options = getOptions();
    if (!options.rememberLastSurfaceType) return;
    if (options.lastSurfaceType !== surfaceValue) {
      options.lastSurfaceType = surfaceValue;
      saveOptions(options);
      log(`[SurfaceType] Remembered last surface type: ${SURFACE_TYPES[surfaceValue]} (${surfaceValue})`);
    }
    updateSurfaceTypeVisuals();
  }

  function addSurfaceTypeListeners() {
    if (!isBeta) return;
    const surfaceControl = document.querySelector('#edit-panel [data-testid="segment-surface-control"]');
    if (!surfaceControl) return;

    // Compact mode: wz-checkable-chip items inside wz-chip-select
    const chipSelect = surfaceControl.querySelector('wz-chip-select');
    if (chipSelect) {
      chipSelect.querySelectorAll('wz-checkable-chip[value]').forEach((chip) => {
        if (chip._ezroadmod_surface_listener) return;
        chip._ezroadmod_surface_listener = true;
        chip.addEventListener('click', (e) => {
          if (_applyingSurfaceType || !e.isTrusted) return;
          const surfaceValue = parseInt(chip.getAttribute('value'), 10);
          saveLastSurfaceType(surfaceValue);
        });
      });
    }

    // Non-compact mode: wz-select dropdown + wz-option items
    const selectEl = surfaceControl.querySelector('wz-select[data-testid="segment-surface-select"]');
    if (selectEl) {
      selectEl.querySelectorAll('wz-option[value]').forEach((opt) => {
        if (opt._ezroadmod_surface_listener) return;
        opt._ezroadmod_surface_listener = true;
        opt.addEventListener('click', (e) => {
          if (_applyingSurfaceType || !e.isTrusted) return;
          const surfaceValue = parseInt(opt.getAttribute('value'), 10);
          saveLastSurfaceType(surfaceValue);
        });
      });

      if (!selectEl._ezroadmod_surface_listener) {
        selectEl._ezroadmod_surface_listener = true;
        selectEl.addEventListener('click', () => {
          requestAnimationFrame(updateSurfaceTypeVisuals);
        });
        selectEl.addEventListener('change', (e) => {
          // Do not check e.isTrusted here because Stencil emits custom change events.
          if (_applyingSurfaceType) return;
          const rawVal =
            e.detail?.value ??
            selectEl.getAttribute('value') ??
            selectEl.getAttribute('data-selected-value');
          const surfaceValue = parseInt(rawVal, 10);
          saveLastSurfaceType(surfaceValue);
        });
      }
    }

    updateSurfaceTypeVisuals();
  }

  function waitForSurfaceControl(timeoutMs = 600) {
    const existing = document.querySelector('#edit-panel [data-testid="segment-surface-control"]');
    if (existing) return Promise.resolve(existing);

    return new Promise((resolve) => {
      let settled = false;
      let unsub = null;
      let pollId = null;
      let timerId = null;

      const finish = (el) => {
        if (settled) return;
        settled = true;
        if (typeof unsub === 'function') {
          try { unsub(); } catch (e) {}
        }
        if (pollId) clearInterval(pollId);
        if (timerId) clearTimeout(timerId);
        resolve(el || null);
      };

      const checkNow = () => {
        const el = document.querySelector('#edit-panel [data-testid="segment-surface-control"]');
        if (el) finish(el);
      };

      try {
        unsub = wmeSDK.Events.on({
          eventName: 'wme-feature-editor-opened',
          eventHandler: ({ featureType } = {}) => {
            if (featureType === 'segment') {
              requestAnimationFrame(checkNow);
            }
          },
        });
      } catch (e) {}

      pollId = setInterval(checkNow, 50);
      timerId = setTimeout(
        () => finish(document.querySelector('#edit-panel [data-testid="segment-surface-control"]')),
        timeoutMs
      );
    });
  }

  async function applySurfaceTypeDOM(targetValue) {
    if (!isBeta || !isValidSurfaceType(targetValue)) return 'skipped';

    const initialControl = await waitForSurfaceControl(600);
    if (!initialControl) {
      log(`[SurfaceType] Surface control not found in edit panel; skipping (${SURFACE_TYPES[targetValue]}).`);
      return 'skipped';
    }

    const getControl = () => document.querySelector('#edit-panel [data-testid="segment-surface-control"]');
    const readSelectValue = (sel) =>
      parseInt(sel.getAttribute('data-selected-value') ?? sel.getAttribute('value'), 10);
    const isChipChecked = (chip) =>
      Boolean(chip && chip.hasAttribute('checked') && chip.getAttribute('checked') !== 'false');

    const isApplied = () => {
      const ctrl = getControl();
      if (!ctrl) return false;
      const cs = ctrl.querySelector('wz-chip-select');
      if (cs) {
        return isChipChecked(cs.querySelector(`wz-checkable-chip[value="${targetValue}"]`));
      }
      const sel = ctrl.querySelector('wz-select[data-testid="segment-surface-select"]');
      if (sel) {
        return readSelectValue(sel) === targetValue;
      }
      return false;
    };

    const waitUntilApplied = async (maxWaitMs = 150) => {
      const start = Date.now();
      while (Date.now() - start < maxWaitMs) {
        if (isApplied()) return true;
        await sleep(25);
      }
      return isApplied();
    };

    let result = 'skipped';
    _applyingSurfaceType = true;
    try {
      const chipSelect = initialControl.querySelector('wz-chip-select');
      const selectEl = initialControl.querySelector('wz-select[data-testid="segment-surface-select"]');

      if (chipSelect) {
        const chip = chipSelect.querySelector(`wz-checkable-chip[value="${targetValue}"]`);
        if (!chip) {
          log(`[SurfaceType] Compact chip value=${targetValue} not found.`);
          return 'skipped';
        }
        if (isChipChecked(chip)) {
          result = 'already';
        } else {
          chip.click();
          if (!(await waitUntilApplied(80))) {
            const innerChip = chip.shadowRoot?.querySelector('.wz-chip');
            if (innerChip) {
              innerChip.click();
              await waitUntilApplied(120);
            }
          }
          result = isApplied() ? 'updated' : 'skipped';
        }
      } else if (selectEl) {
        if (readSelectValue(selectEl) === targetValue) {
          result = 'already';
        } else {
          const optionEl = selectEl.querySelector(`wz-option[value="${targetValue}"]`);
          if (!optionEl) {
            log(`[SurfaceType] Select option value=${targetValue} not found.`);
            return 'skipped';
          }
          optionEl.click();
          if (!(await waitUntilApplied(80))) {
            const selectBox = selectEl.shadowRoot?.querySelector('.select-box');
            if (selectBox) {
              selectBox.click();
              await sleep(30);
              optionEl.click();
              if (!(await waitUntilApplied(120))) {
                selectBox.click();
              }
            }
          }
          result = isApplied() ? 'updated' : 'skipped';
        }
      }
    } catch (e) {
      log(`[SurfaceType] Error applying surface type ${SURFACE_TYPES[targetValue]}: ${e.message || e}`);
      result = 'skipped';
    } finally {
      _applyingSurfaceType = false;
    }

    if (result === 'updated') {
      await sleep(50);
    }
    addSurfaceTypeListeners();
    log(`[SurfaceType] Apply ${SURFACE_TYPES[targetValue]} (${targetValue}) -> ${result}`);
    return result;
  }
  // ===== End WME Beta Surface Type Helpers =====
  

  const WME_EZRoads_Mod_bootstrap = async () => {
    let topCountry = null;
    try {
      topCountry = await wmeSDK.DataModel.Countries.getTopCountry();
    } catch (e) {
      topCountry = null;
    }

    if (!document.getElementById('edit-panel') || !topCountry) {
      setTimeout(WME_EZRoads_Mod_bootstrap, 250);
      return;
    }

    if (await wmeSDK.State.isReady()) {
      await WME_EZRoads_Mod_init();
    } else {
      wmeSDK.Events.once({ eventName: 'wme-ready' }).then(() => WME_EZRoads_Mod_init());
    }
  };

  let openPanel;

  const WME_EZRoads_Mod_init = async () => {
    log('Initing');

    // Pre-load legacy WazeActionSetTurn once WME is ready (used only for U-turn writes,
    // which SDK DataModel.Turns.updateTurn does not yet support).
    ensureWazeActionSetTurnLoaded();

    // Initialize all WME SDK shortcuts (feature toggles + actions) using unified pattern
    // Replaces legacy W.accelerators system for all 30+ shortcuts
    await initializeSDKShortcuts();
    // Auto-save SDK shortcut key changes on page unload + polling
    window.addEventListener('beforeunload', checkSDKShortcutsChanged);
    setInterval(checkSDKShortcutsChanged, 5000);

    // All shortcuts (feature toggles + actions) are now registered via initializeSDKShortcuts()
    // using the unified pattern. Legacy W.accelerators system has been removed.
    log('All shortcuts initialized via SDK (unified pattern)');

    // --- ENHANCED: Add event listeners to each road-type chip for direct click handling ---
    // Global flag to suppress attribute copy when chip is clicked
    window.suppressCopySegmentAttributes = false;
    function addRoadTypeChipListeners() {
      const chipSelect = document.querySelector('.road-type-chip-select');
      if (!chipSelect) return;
      const chips = chipSelect.querySelectorAll('wz-checkable-chip');
      chips.forEach((chip) => {
        if (!chip._ezroadmod_listener) {
          chip._ezroadmod_listener = true;
          chip.addEventListener('click', function () {
            // Log every chip click for debugging
            log(`${scriptName} Chip clicked: value=` + chip.getAttribute('value') + ', checked=' + chip.getAttribute('checked'));
            setTimeout(async () => {
              // Only act if this chip is now the selected one (checked="")
              if (chip.getAttribute('checked') === '') {
                const rtValue = parseInt(chip.getAttribute('value'), 10);
                log(`${scriptName} Detected chip selection, applying EZRoadMod logic for roadType value: ` + rtValue);
                if (isNaN(rtValue)) return;
                const options = getOptions();
                options.roadType = rtValue;
                saveOptions(options);
                if (typeof updateRoadTypeRadios === 'function') {
                  updateRoadTypeRadios(rtValue);
                }
                try {
                  const selection = await wmeSDK.Editing.getSelection();
                if (selection && selection.objectType === 'segment') {
                    await wmeSDK.Editing.setSelection({ selection });
                  }
                } catch (e) {
                  log(`Chip selection reselect error: ${e}`);
                }
                setTimeout(() => {
                  log(`${scriptName} Calling handleUpdate() after chip click for roadType value: ` + rtValue);
                  window.suppressCopySegmentAttributes = true;
                  Promise.resolve(handleUpdate()).finally(() => {
                    window.suppressCopySegmentAttributes = false;
                  });
                }, 100);
              }
            }, 50);
          });
        }
      });
    }

    // Call after panel is available and after any UI changes that might re-render the chips
    setTimeout(addRoadTypeChipListeners, 1200);
    // Also call after every edit panel mutation to re-attach listeners
    // Observe the edit panel for segment changes and add the quick update button
    const roadObserver = new MutationObserver((mutations) => {
      mutations.forEach((mutation) => {
        for (let i = 0; i < mutation.addedNodes.length; i++) {
          const addedNode = mutation.addedNodes[i];
          if (addedNode.nodeType === Node.ELEMENT_NODE) {
            let editSegment = addedNode.querySelector('#segment-edit-general');
            if (editSegment) {
              openPanel = editSegment;
              const parentElement = editSegment.parentNode;
              if (!parentElement.querySelector('[data-ez-roadmod-button="true"]')) {
                log('Creating Quick Set Road button for this panel');
                const quickButton = document.createElement('wz-button');
                quickButton.setAttribute('type', 'button');
                quickButton.setAttribute('style', 'margin-bottom: 5px; width: 100%');
                quickButton.setAttribute('disabled', 'false');
                quickButton.setAttribute('data-ez-roadmod-button', 'true');
                quickButton.setAttribute('id', 'ez-roadmod-quick-button-' + Date.now()); // Unique ID using timestamp
                quickButton.classList.add('send-button', 'ez-comment-button');
                quickButton.textContent = 'Quick Update Segment';
                parentElement.insertBefore(quickButton, editSegment);
                quickButton.addEventListener('mousedown', () => handleUpdate());
                log('Button created for current panel');
              } else {
                log('This panel already has the button, skipping creation');
              }
              // Always re-attach chip listeners after panel mutation
              addRoadTypeChipListeners();
              // Add lane count buttons if enabled
              addLaneCountButtons();
            }
          }
        }
      });
    });
    roadObserver.observe(document.getElementById('edit-panel'), {
      childList: true,
      subtree: true,
    });

    // WME Beta surface type listeners driven by SDK wme-feature-editor-opened event
    if (isBeta) {
      const attachSurfaceListeners = () => {
        addSurfaceTypeListeners();
        requestAnimationFrame(addSurfaceTypeListeners);
        // Covers minor render delay after wme-feature-editor-opened fires
        setTimeout(addSurfaceTypeListeners, 150);
      };

      wmeSDK.Events.on({
        eventName: 'wme-feature-editor-opened',
        eventHandler: ({ featureType } = {}) => {
          if (featureType !== 'segment') return;
          attachSurfaceListeners();
        },
      });

      // Re-attach if user switches compact <-> non-compact mode while a segment stays selected
      wmeSDK.Events.on({
        eventName: 'wme-user-settings-changed',
        eventHandler: () => setTimeout(addSurfaceTypeListeners, 150),
      });

      // Cover permalink loads where a segment editor is already open at init
      attachSurfaceListeners();
    }

    constructSettings();

    function updateRoadTypeRadios(newValue) {
      $(`input[name="defaultRoad"]`).each(function () {
        if (parseInt($(this).attr('data-road-value'), 10) === newValue) {
          $(this).prop('checked', true);
        } else {
          $(this).prop('checked', false);
        }
      });
    }

    // Initialize segment length display layer
    await initSegmentLengthLayer();

    // Inject Dashboard Buttons (stop polling once mounted)
    const geoBtnInterval = setInterval(async () => {
      await addGeometryFixButton();
      if (document.getElementById('ezroad-fix-geometry-btn')) clearInterval(geoBtnInterval);
    }, 2000);
    const connBtnInterval = setInterval(() => {
      addConnectionCheckButton();
      if (document.getElementById('ezroad-connection-btn')) clearInterval(connBtnInterval);
    }, 2000);
    await addGeometryFixButton();
    addConnectionCheckButton();

    log('Completed Init');
  };

  // ===== Geometry Quality Check Helper =====
  /**
   * Checks if any intermediate geometry nodes are too close to segment endpoints
   * @param {Object} segment - WME segment object
   * @param {number} thresholdMeters - Distance threshold in meters (default: 2)
   * @returns {Object} { hasIssue: boolean, details: Array }
   */
  function checkGeometryNodePlacement(segment, thresholdMeters = 2) {
    if (!segment || !segment.geometry || !segment.geometry.coordinates) {
      return { hasIssue: false, details: [] };
    }

    if (typeof turf === 'undefined') {
      log('ERROR: Turf.js is not loaded!');
      return { hasIssue: false, details: [] };
    }

    const coords = segment.geometry.coordinates;

    // Need at least 3 points (start, intermediate, end) to have geometry nodes
    if (coords.length < 3) {
      return { hasIssue: false, details: [] };
    }

    const nodeA = turf.point(coords[0]); // First coordinate (Node A)
    const nodeB = turf.point(coords[coords.length - 1]); // Last coordinate (Node B)
    const issues = [];

    // Check intermediate points (geometry nodes)
    for (let i = 1; i < coords.length - 1; i++) {
      const geometryNode = turf.point(coords[i]);

      // Calculate distance to Node A
      const distanceToA = turf.distance(geometryNode, nodeA, { units: 'meters' });
      if (distanceToA <= thresholdMeters) {
        issues.push({
          nodeIndex: i,
          distanceToA: distanceToA,
          distanceToB: null,
          closeTo: 'A',
          coordinates: coords[i],
        });
      }

      // Calculate distance to Node B
      const distanceToB = turf.distance(geometryNode, nodeB, { units: 'meters' });
      if (distanceToB <= thresholdMeters) {
        issues.push({
          nodeIndex: i,
          distanceToA: null,
          distanceToB: distanceToB,
          closeTo: 'B',
          coordinates: coords[i],
        });
      }
    }

    return {
      hasIssue: issues.length > 0,
      details: issues,
      segmentId: segment.id,
      totalGeometryNodes: coords.length - 2, // Exclude start and end
    };
  }

  // ===== Segment Connection Validation Helper =====
  // Per-rebuild caches to avoid redundant node lookups and distance calculations
  // across multiple segments sharing the same node. Cleared each rebuild cycle.
  // _nodeConnectionMap is built upfront from ALL segments (by fromNodeId/toNodeId)
  // to avoid relying on node.connectedSegmentIds which may be incomplete during panning.
  let _nodeConnectionMap = null;   // Map<nodeId, number> - count of segments connected to each node
  let _nodeDistanceCache = null;  // Map<nodeId, {distance: number|null, coordinates: Array}>

  /**
   * Checks if a segment's A or B node is disconnected (no other segments attached)
   * but is within the given radius of another segment's geometry.
   * Uses the pre-built _nodeConnectionMap (from ALL segments' fromNodeId/toNodeId)
   * for reliable dangling detection, avoiding SDK node.connectedSegmentIds
   * which may be incomplete during panning.
   * Results are cached per nodeId across the current rebuild cycle.
   * @param {Object} segment - WME segment object
   * @param {number} radiusMeters - Search radius in meters (default: 5)
   * @param {Array} allSegments - Array of all segments for proximity check
   * @returns {Object} { hasIssue: boolean, details: Array }
   */
  async function checkSegmentConnection(segment, radiusMeters = 5, allSegments = []) {
    if (!segment || !segment.geometry || !segment.geometry.coordinates) {
      return { hasIssue: false, details: [] };
    }

    if (typeof turf === 'undefined') {
      log('ERROR: Turf.js is not loaded!');
      return { hasIssue: false, details: [] };
    }

    const issues = [];
    const segmentId = segment.id;

    // Initialize distance cache on first call per rebuild cycle
    if (!_nodeDistanceCache) _nodeDistanceCache = new Map();

    function isNodeDangling(nodeId) {
      const count = _nodeConnectionMap ? _nodeConnectionMap.get(nodeId) : 0;
      return !count || count <= 1;
    }

    function isNodePartial(nodeId) {
      try {
        if (typeof W !== 'undefined' && W.model && W.model.nodes) {
          const wNode = W.model.nodes.getObjectById(nodeId);
          return wNode && wNode.attributes && wNode.attributes.partial === true;
        }
      } catch (e) {
        // W model not available — assume not partial
      }
      return false;
    }

    async function getNodeClosestDistance(nodeId) {
      if (_nodeDistanceCache.has(nodeId)) {
        return _nodeDistanceCache.get(nodeId);
      }

      let distance = null;
      let coords = null;
      try {
        const node = await wmeSDK.DataModel.Nodes.getById({ nodeId });
        if (node && node.geometry && node.geometry.coordinates) {
          coords = node.geometry.coordinates;
          const nodePoint = turf.point(coords);
          distance = findClosestSegmentDistance(nodePoint, segmentId, allSegments, segment.elevationLevel, radiusMeters);
        }
      } catch (e) {
        log(`Error computing distance for node ${nodeId}: ${e}`);
      }

      const result = { distance, coordinates: coords };
      _nodeDistanceCache.set(nodeId, result);
      return result;
    }

    function getSegmentAngleAtNode(side, geometryCoords) {
      const coords = geometryCoords;
      if (side === 'A') {
        return Math.atan2(coords[1][1] - coords[0][1], coords[1][0] - coords[0][0]);
      } else {
        const last = coords.length - 1;
        return Math.atan2(coords[last - 1][1] - coords[last][1], coords[last - 1][0] - coords[last][0]);
      }
    }

    // Check A side (fromNode) — skip partial nodes (incomplete data at map edge)
    if (segment.fromNodeId != null) {
      const nodeId = segment.fromNodeId;
      if (!isNodePartial(nodeId) && isNodeDangling(nodeId)) {
        const cached = await getNodeClosestDistance(nodeId);
        if (cached.distance !== null && cached.distance <= radiusMeters && cached.coordinates) {
          issues.push({
            side: 'A',
            nodeId: nodeId,
            coordinates: cached.coordinates,
            distance: cached.distance,
            segmentId: segmentId,
            angle: getSegmentAngleAtNode('A', segment.geometry.coordinates),
          });
        }
      }
    }

    // Check B side (toNode) — skip partial nodes (incomplete data at map edge)
    if (segment.toNodeId != null) {
      const nodeId = segment.toNodeId;
      if (!isNodePartial(nodeId) && isNodeDangling(nodeId)) {
        const cached = await getNodeClosestDistance(nodeId);
        if (cached.distance !== null && cached.distance <= radiusMeters && cached.coordinates) {
          issues.push({
            side: 'B',
            nodeId: nodeId,
            coordinates: cached.coordinates,
            distance: cached.distance,
            segmentId: segmentId,
            angle: getSegmentAngleAtNode('B', segment.geometry.coordinates),
          });
        }
      }
    }

    return {
      hasIssue: issues.length > 0,
      details: issues,
      segmentId: segment.id,
    };
  }

  /**
   * Finds the minimum distance from a point to any other drivable segment's geometry (excluding self).
   * Applies elevation and drivability filters matching WME Validator (checks 107/108) behavior:
   *   - Skips segments at different elevation levels
   *   - Skips non-drivable segments (footpath, pedestrian, stairway, ferry, railway, runway)
   *   - Skips segments with null fromNode/toNode (newly split unsaved segments)
   * @param {Object} point - Turf.js point
   * @param {number} excludeSegmentId - Segment ID to exclude from search
   * @param {Array} allSegments - Array of all segments
   * @param {number} segmentElevation - Elevation level of the segment being checked
   * @param {number} radiusMeters - Search radius in meters (for spatial pre-filter)
   * @returns {number|null} Minimum distance in meters, or null if no segments to check
   */
  function findClosestSegmentDistance(point, excludeSegmentId, allSegments, segmentElevation, radiusMeters) {
    let minDistance = null;

    // Pre-compute the point's bounding box for the search radius.
    // 1 degree of latitude ≈ 111320 m; longitude degrees vary with cos(lat).
    const [plon, plat] = point.geometry.coordinates;
    const latRad = radiusMeters / 111320;
    const lonRad = radiusMeters / (111320 * Math.cos(plat * Math.PI / 180));
    const pMinLat = plat - latRad, pMaxLat = plat + latRad;
    const pMinLon = plon - lonRad, pMaxLon = plon + lonRad;

    allSegments.forEach((otherSeg) => {
      if (otherSeg.id === excludeSegmentId) return;
      if (!otherSeg.geometry || !otherSeg.geometry.coordinates || otherSeg.geometry.coordinates.length < 2) return;

      // Skip segments with null nodes (newly split unsaved segments) — matches WME Validator
      if (otherSeg.fromNodeId == null && otherSeg.toNodeId == null) return;

      // Only consider segments at the same elevation level — matches WME Validator 107/108
      if (typeof segmentElevation === 'number' && typeof otherSeg.elevationLevel === 'number' &&
          segmentElevation !== otherSeg.elevationLevel) return;

      // Skip non-drivable segments in proximity check — matches WME Validator
      if (otherSeg.isDrivable === false || isNonDrivableType(otherSeg.roadType)) return;

      try {
        const coords = otherSeg.geometry.coordinates;

        // Spatial bounding box pre-filter: compute the segment's bounding box and
        // check overlap with the point's radius box. If no overlap, the segment
        // cannot be within radiusMeters — skip the expensive pointToLineDistance.
        let segMinLat = coords[0][1], segMaxLat = coords[0][1];
        let segMinLon = coords[0][0], segMaxLon = coords[0][0];
        for (let i = 1; i < coords.length; i++) {
          const lon = coords[i][0], lat = coords[i][1];
          if (lat < segMinLat) segMinLat = lat;
          else if (lat > segMaxLat) segMaxLat = lat;
          if (lon < segMinLon) segMinLon = lon;
          else if (lon > segMaxLon) segMaxLon = lon;
        }
        // No overlap between segment bounding box and point's radius box
        if (segMaxLat < pMinLat || segMinLat > pMaxLat ||
            segMaxLon < pMinLon || segMinLon > pMaxLon) {
          return;
        }

        // Precise distance to the full segment geometry using pointToLineDistance
        const dist = turf.pointToLineDistance(point, otherSeg.geometry, { units: 'meters' });
        if (minDistance === null || dist < minDistance) {
          minDistance = dist;
        }
      } catch (e) {
        // Skip segments with invalid geometry
      }
    });

    return minDistance;
  }

  // ===== Segment Connection Highlight Layer =====
  const CONNECTION_HIGHLIGHT_LAYER = 'EZRoadMod.connectionHighlight';

  // ===== Segment Length Display Functionality =====
  let segmentLengthContainer = null;
  let segmentLabelCache = []; // Cache segment data and label elements

  // Store last map bounds to detect changes
  let lastBounds = null;
  let lastZoom = null;
  let updateInterval = null;
  let isMapMoving = false;
  let updateFrameRequest = null;
  let moveEndTimer = null;
  let _overlayRenderGen = 0;

  // Define helper functions first
  function clearSegmentLengthDisplay() {
    if (segmentLengthContainer) {
      segmentLengthContainer.innerHTML = '';
    }
    segmentLabelCache = [];
  }

  // Rebuild segment data and create new labels (expensive - only on zoom/data changes)
  async function rebuildSegmentLengthDisplay() {
    const gen = ++_overlayRenderGen;
    const options = getOptions();

    // Update dashboard count if exists (even if hidden)
    const countBadge = document.getElementById('ezroad-geometry-error-count');

    if ((!options.showSegmentLength && !options.checkGeometryIssues && !options.validateNodeConnection) || !segmentLengthContainer) {
      if (countBadge) countBadge.style.display = 'none';
      return;
    }

    if (typeof turf === 'undefined') {
      log('ERROR: Turf.js is not loaded!');
      return;
    }

    let issueCount = 0; // Count for geometry nodes near endpoints (📍 pin icon - bug button)
    const segmentsWithIssues = new Set(); // Track unique segments with geometry node issues
    let connectionIssueCount = 0; // Count for segment connection issues (⚠️ warning icon)
    const segmentsWithConnectionIssues = new Map(); // Map<segmentId, geometry>

    try {
      const currentZoom = await wmeSDK.Map.getZoomLevel();
      if (gen !== _overlayRenderGen) return;

      // Check if any feature can be shown at this zoom level
      const canShowGeometry = options.checkGeometryIssues && currentZoom >= 18;
      const canShowLength = options.showSegmentLength && currentZoom >= 18;
      const canShowConnection = options.validateNodeConnection && currentZoom >= 16;
      if (!canShowGeometry && !canShowLength && !canShowConnection) {
        clearSegmentLengthDisplay();
        if (countBadge) countBadge.style.display = 'none';
        try {
          await wmeSDK.Map.removeAllFeaturesFromLayer({ layerName: CONNECTION_HIGHLIGHT_LAYER });
        } catch (e) { /* layer may not exist yet */ }
        return;
      }

      const [allSegments, extent] = await Promise.all([
        wmeSDK.DataModel.Segments.getAll(),
        wmeSDK.Map.getMapExtent(),
      ]);
      if (gen !== _overlayRenderGen) return;

      if (!extent || !allSegments || allSegments.length === 0) {
        clearSegmentLengthDisplay();
        if (countBadge) countBadge.style.display = 'none';
        return;
      }

      clearSegmentLengthDisplay();

      // Clear & rebuild per-cycle caches for segment connection validation only when needed
      _nodeConnectionMap = null;
      _nodeDistanceCache = null;
      if (canShowConnection && options.validateNodeConnection) {
        _nodeConnectionMap = new Map();
        for (const seg of allSegments) {
          if (seg.fromNodeId != null) {
            _nodeConnectionMap.set(seg.fromNodeId, (_nodeConnectionMap.get(seg.fromNodeId) || 0) + 1);
          }
          if (seg.toNodeId != null) {
            _nodeConnectionMap.set(seg.toNodeId, (_nodeConnectionMap.get(seg.toNodeId) || 0) + 1);
          }
        }
      }

      const mapBounds = {
        west: extent[0],
        south: extent[1],
        east: extent[2],
        north: extent[3],
      };

      const viewportSegments = allSegments.filter((seg) =>
        segmentOverlapsBounds(seg, mapBounds.west, mapBounds.south, mapBounds.east, mapBounds.north)
      );

      const fragment = document.createDocumentFragment();
      const newLabelCache = [];

      for (const segment of viewportSegments) {
        if (gen !== _overlayRenderGen) return;
        try {
          const geometry = segment.geometry;
          if (!geometry || !geometry.coordinates || geometry.coordinates.length < 2) {
            continue;
          }

            // Skip roundabouts (segments that are part of a junction)
            if (segment.junctionId !== null) {
            continue;
            }

          // 1. Check for geometry nodes near endpoints
          if (canShowGeometry && options.checkGeometryIssues) {
            const geoResult = checkGeometryNodePlacement(segment, options.geometryIssueThreshold);
            if (geoResult.hasIssue) {
              let hasVisibleIssue = false;
              geoResult.details.forEach((issue) => {
                if (issue.coordinates[0] < mapBounds.west || issue.coordinates[0] > mapBounds.east || issue.coordinates[1] < mapBounds.south || issue.coordinates[1] > mapBounds.north) {
                  return;
                }

                hasVisibleIssue = true;
                const distVal = issue.distanceToA ?? issue.distanceToB ?? 0;

                const pinDiv = document.createElement('div');
                pinDiv.innerHTML = '📍'; // Pin icon
                pinDiv.style.position = 'absolute';
                pinDiv.style.width = '30px';
                pinDiv.style.height = '30px';
                pinDiv.style.display = 'flex';
                pinDiv.style.alignItems = 'center';
                pinDiv.style.justifyContent = 'center';
                pinDiv.style.fontSize = '30px';
                pinDiv.style.pointerEvents = 'none';
                pinDiv.title = `Node too close to ${issue.closeTo === 'A' ? 'start' : 'end'}: ${Math.round(distVal * 10) / 10}m`;

                fragment.appendChild(pinDiv);

                newLabelCache.push({
                  lon: issue.coordinates[0],
                  lat: issue.coordinates[1],
                  labelDiv: pinDiv,
                  offsetX: 15, // Center of 30px
                  offsetY: 30, // Shift up (full height)
                });
              });
              if (hasVisibleIssue) {
                segmentsWithIssues.add(segment.id);
              }
            }
          }

          // 2. Check for segment connection issues (dangling node near another segment)
          const segIsDrivable = segment.isDrivable !== false && !isNonDrivableType(segment.roadType);
          if (canShowConnection && options.validateNodeConnection && segIsDrivable) {
            const segLength = typeof segment.length === 'number'
              ? segment.length
              : turf.length(turf.lineString(geometry.coordinates), { units: 'meters' });
            if (segLength >= options.connectionCheckRadius) {
              const connResult = await checkSegmentConnection(segment, options.connectionCheckRadius, allSegments);
              if (gen !== _overlayRenderGen) return;
            if (connResult.hasIssue) {
                segmentsWithConnectionIssues.set(segment.id, geometry);

              connResult.details.forEach((issue) => {
                if (issue.coordinates[0] < mapBounds.west || issue.coordinates[0] > mapBounds.east || issue.coordinates[1] < mapBounds.south || issue.coordinates[1] > mapBounds.north) {
                  return;
                }

                const warnDiv = document.createElement('div');
                  warnDiv.innerHTML = '<i class="w-icon w-icon-avoid-highways" style="font-size: 30px; color: red; background: rgba(255, 255, 255, 0.5)"></i>';
                warnDiv.style.position = 'absolute';
                warnDiv.style.width = '24px';
                warnDiv.style.height = '24px';
                warnDiv.style.display = 'flex';
                warnDiv.style.alignItems = 'center';
                warnDiv.style.justifyContent = 'center';
                warnDiv.style.fontSize = '24px';
                  warnDiv.style.pointerEvents = 'auto';
                warnDiv.title = `Segment ${issue.side} side disconnected but only ${Math.round(issue.distance * 10) / 10}m from another segment`;

                fragment.appendChild(warnDiv);

                  newLabelCache.push({
                  lon: issue.coordinates[0],
                  lat: issue.coordinates[1],
                  labelDiv: warnDiv,
                    offsetX: 12,
                    offsetY: 24,
                    angle: issue.angle,
                });
              });
            }
            }
          }

          // 3. Show Segment Length
          if (canShowLength && options.showSegmentLength) {
            const lengthMeters = typeof segment.length === 'number'
              ? segment.length
              : turf.length(turf.lineString(geometry.coordinates), { units: 'meters' });

            if (lengthMeters <= 20) {
              const line = turf.lineString(geometry.coordinates);
              const midPointFeature = turf.along(line, lengthMeters / 2, { units: 'meters' });
              const midCoords = midPointFeature.geometry.coordinates;

              if (midCoords[0] >= mapBounds.west && midCoords[0] <= mapBounds.east && midCoords[1] >= mapBounds.south && midCoords[1] <= mapBounds.north) {
                const labelDiv = document.createElement('div');
                labelDiv.style.position = 'absolute';
                labelDiv.style.width = '30px';
                labelDiv.style.height = '30px';
                labelDiv.style.borderRadius = '50%';
                labelDiv.style.backgroundColor = '#ff6600a1';
                labelDiv.style.display = 'flex';
                labelDiv.style.alignItems = 'center';
                labelDiv.style.justifyContent = 'center';
                labelDiv.style.color = 'white';
                labelDiv.style.fontSize = '12px';
                labelDiv.style.fontWeight = 'bold';
                labelDiv.style.pointerEvents = 'none';
                labelDiv.textContent = Math.round(lengthMeters);

                fragment.appendChild(labelDiv);

                newLabelCache.push({
                  lon: midCoords[0],
                  lat: midCoords[1],
                  labelDiv: labelDiv,
                  offsetX: 15,
                  offsetY: 35,
                });
              }
            }
          }
        } catch (err) {
          // Silent error handling
        }
      }

      if (gen !== _overlayRenderGen) return;

      segmentLabelCache = newLabelCache;
      segmentLengthContainer.appendChild(fragment);

      await updateSegmentLabelPositions(gen);
      if (gen !== _overlayRenderGen) return;

      issueCount = segmentsWithIssues.size;
      connectionIssueCount = segmentsWithConnectionIssues.size;

      if (countBadge) {
        if (issueCount > 0 && options.checkGeometryIssues) {
          countBadge.value = issueCount;
          countBadge.style.display = 'inline-flex';
          const bugIcon = document.getElementById('ezroad-bug-icon');
          if (bugIcon) bugIcon.style.color = '#ff3333ff';
        } else {
          countBadge.style.display = 'none';
          const bugIcon = document.getElementById('ezroad-bug-icon');
          if (bugIcon) bugIcon.style.color = '#33CCFF';
        }
      }

      const connBadge = document.getElementById('ezroad-connection-error-count');
      if (connBadge) {
        if (connectionIssueCount > 0 && options.validateNodeConnection) {
          connBadge.value = connectionIssueCount;
          connBadge.style.display = 'inline-flex';
          const connIcon = document.getElementById('ezroad-connection-icon');
          if (connIcon) connIcon.style.color = '#ff3333ff';
        } else {
          connBadge.style.display = 'none';
          const connIcon = document.getElementById('ezroad-connection-icon');
          if (connIcon) connIcon.style.color = '#33CCFF';
        }
      }

      // Highlight segments with connection issues on the map
      try {
        await wmeSDK.Map.removeAllFeaturesFromLayer({ layerName: CONNECTION_HIGHLIGHT_LAYER });
      } catch (e) { /* layer may not exist yet */ }

      if (gen !== _overlayRenderGen) return;

      if (connectionIssueCount > 0 && options.validateNodeConnection) {
        const highlightFeatures = [];
        segmentsWithConnectionIssues.forEach((geom, segId) => {
          if (geom) {
            highlightFeatures.push({
              type: 'Feature',
              id: `conn_highlight_${segId}`,
              geometry: geom,
              properties: { featureType: 'connectionHighlight' },
            });
          }
        });
        if (highlightFeatures.length > 0) {
          try {
            await wmeSDK.Map.addFeaturesToLayer({
              layerName: CONNECTION_HIGHLIGHT_LAYER,
              features: highlightFeatures,
            });
          } catch (e) {
            log(`Error highlighting connection issues: ${e}`);
          }
        }
        log(`Connection issues: ${connectionIssueCount} segments with dangling endpoints near other segments`);
      }
    } catch (error) {
      log('Error rebuilding segment length display: ' + error.message);
    }
  }

  // Fast position update - only updates pixel positions of existing labels
  async function updateSegmentLabelPositions(gen = _overlayRenderGen) {
    if (!segmentLengthContainer || segmentLabelCache.length === 0) {
      return;
    }

    try {
      const snapshot = segmentLabelCache.slice();
      let zoom = 19;
      try {
        zoom = await wmeSDK.Map.getZoomLevel();
      } catch (e) {
        zoom = 19;
      }

      const pixels = await Promise.all(
        snapshot.map((cached) =>
          wmeSDK.Map.getMapPixelFromLonLat({
          lonLat: { lon: cached.lon, lat: cached.lat },
          }).catch(() => null)
        )
      );

      if (gen !== _overlayRenderGen) return;

            const perpDist = zoom >= 22 ? 40 :
                            zoom === 21 ? 35 :
                            zoom === 20 ? 30 :
                            zoom === 19 ? 25 :
                            zoom === 18 ? 20 :
                            zoom === 17 ? 15 :
                                          10; // zoom 16 and below

      snapshot.forEach((cached, idx) => {
        const pixel = pixels[idx];
        if (pixel && typeof pixel.x === 'number' && typeof pixel.y === 'number') {
          let offX = cached.offsetX || 15;
          let offY = cached.offsetY || 35;

          if (cached.angle !== undefined) {
            const screenAngle = -cached.angle + Math.PI / 2; // 90° clockwise
            offX += Math.cos(screenAngle) * perpDist;
            offY += -Math.sin(screenAngle) * perpDist;
          }

          cached.labelDiv.style.left = pixel.x - offX + 'px';
          cached.labelDiv.style.top = pixel.y - offY + 'px';
        }
      });
    } catch (err) {
      // Silent error handling
    }
  }

  // Poll for map changes and update display
  async function checkAndUpdate() {
    // Do not update if map is currently moving
    if (typeof isMapMoving !== 'undefined' && isMapMoving) return;

    const options = getOptions();
    if (!options.showSegmentLength && !options.checkGeometryIssues && !options.validateNodeConnection) {
      if (segmentLengthContainer) segmentLengthContainer.style.display = 'none';
      return;
    } else {
      if (segmentLengthContainer) segmentLengthContainer.style.display = 'block';
    }

    try {
      let extent;
      let currentZoom;

      try {
        [extent, currentZoom] = await Promise.all([
          wmeSDK.Map.getMapExtent(),
          wmeSDK.Map.getZoomLevel(),
        ]);
      } catch (e) {
        return;
      }

      if (!extent) return;

      const currentBounds = {
        west: extent[0],
        south: extent[1],
        east: extent[2],
        north: extent[3],
      };

      // Check if map has moved or zoomed
      if (!lastBounds || lastBounds.north !== currentBounds.north || lastBounds.south !== currentBounds.south || lastBounds.east !== currentBounds.east || lastBounds.west !== currentBounds.west || lastZoom !== currentZoom) {
        lastBounds = currentBounds;
        lastZoom = currentZoom;
        await rebuildSegmentLengthDisplay();
      }
    } catch (e) {}
  }

  function handleSegmentLengthToggle() {
    const options = getOptions();

    // Update button visibility immediately on toggle
    addGeometryFixButton();
    addConnectionCheckButton();

    if (options.showSegmentLength || options.checkGeometryIssues || options.validateNodeConnection) {
      if (segmentLengthContainer) segmentLengthContainer.style.display = 'block';

      // Ensure polling is active
      if (!updateInterval) {
        updateInterval = setInterval(checkAndUpdate, 500);
      }
      rebuildSegmentLengthDisplay();
    } else {
      if (segmentLengthContainer) segmentLengthContainer.style.display = 'none';
      clearSegmentLengthDisplay();
      try {
        wmeSDK.Map.removeAllFeaturesFromLayer({ layerName: CONNECTION_HIGHLIGHT_LAYER }).catch(() => {});
      } catch (e) {}

      // Stop polling
      if (updateInterval) {
        clearInterval(updateInterval);
        updateInterval = null;
      }
    }
  }

  async function initSegmentLengthLayer() {
    log('Initializing segment length display layer');

    let viewportDiv;
    try {
      viewportDiv = await wmeSDK.Map.getMapViewportElement();
    } catch (e) {
      log('SDK getMapViewportElement failed, trying fallbacks');
    }

    if (!viewportDiv) {
      viewportDiv = document.querySelector('.ol-viewport') || document.querySelector('#WazeMap') || document.querySelector('#map');
    }

    if (!viewportDiv) {
      log('Map viewport not found');
      return;
    }

    // Create div container for length labels
    segmentLengthContainer = document.createElement('div');
    segmentLengthContainer.id = 'ezroad-segment-length-container';
    segmentLengthContainer.style.position = 'absolute';
    segmentLengthContainer.style.top = '0';
    segmentLengthContainer.style.left = '0';
    segmentLengthContainer.style.width = '100%';
    segmentLengthContainer.style.height = '100%';
    segmentLengthContainer.style.pointerEvents = 'none';
    segmentLengthContainer.style.zIndex = '1000';
    segmentLengthContainer.style.display = 'none'; // Hidden by default

    viewportDiv.appendChild(segmentLengthContainer);
    log('Container appended to map viewport');

    // Event handlers for map movement using SDK events
    const onMapMove = function () {
      isMapMoving = true;
      if (updateFrameRequest) {
        return; // Already scheduled
      }

      updateFrameRequest = requestAnimationFrame(() => {
        updateFrameRequest = null;
        const options = getOptions();
        if ((options.showSegmentLength || options.checkGeometryIssues || options.validateNodeConnection) && segmentLengthContainer && segmentLengthContainer.style.display !== 'none') {
          updateSegmentLabelPositions(); // Fast position update only
        }
      });
    };

    const onMoveEnd = function () {
      isMapMoving = false;
      if (moveEndTimer) clearTimeout(moveEndTimer);
      moveEndTimer = setTimeout(async () => {
        moveEndTimer = null;
      const options = getOptions();
        if ((options.showSegmentLength || options.checkGeometryIssues || options.validateNodeConnection) && segmentLengthContainer) {
        segmentLengthContainer.style.display = 'block';
          await rebuildSegmentLengthDisplay();

          try {
            const [extent, zoom] = await Promise.all([
              wmeSDK.Map.getMapExtent(),
              wmeSDK.Map.getZoomLevel(),
            ]);
            if (extent) {
          lastBounds = {
            west: extent[0],
            south: extent[1],
            east: extent[2],
            north: extent[3],
          };
            }
            lastZoom = zoom;
        } catch (e) {}
      }
      }, 150);
    };

    const onZoomChanged = async function () {
      const options = getOptions();
      if ((options.showSegmentLength || options.checkGeometryIssues || options.validateNodeConnection) && segmentLengthContainer) {
        await rebuildSegmentLengthDisplay();
        try {
          const [extent, zoom] = await Promise.all([
            wmeSDK.Map.getMapExtent(),
            wmeSDK.Map.getZoomLevel(),
          ]);
          if (extent) {
          lastBounds = {
            west: extent[0],
            south: extent[1],
            east: extent[2],
            north: extent[3],
          };
          }
          lastZoom = zoom;
        } catch (e) {}
      }
    };

    // Register SDK event listeners
    wmeSDK.Events.on({
      eventName: 'wme-map-move',
      eventHandler: onMapMove,
    });

    wmeSDK.Events.on({
      eventName: 'wme-map-move-end',
      eventHandler: onMoveEnd,
    });

    wmeSDK.Events.on({
      eventName: 'wme-map-zoom-changed',
      eventHandler: onZoomChanged,
    });

    // U-turn panel: Monitor node selection using native SDK event (wme-selection-changed)
    wmeSDK.Events.on({
      eventName: 'wme-selection-changed',
      eventHandler: async () => {
        try {
          const selection = await wmeSDK.Editing.getSelection();
          
          // Check if a node is selected
          if (selection && selection.objectType === 'node' && selection.ids.length > 0) {
            createUTurnPanel();
          } else {
            removeUTurnPanel();
          }
          
          // Update lane chip highlight when selection changes
          if (typeof updateLaneChipHighlight === 'function') {
            await updateLaneChipHighlight();
          }
        } catch (e) {
          log(`[EZRoad] Error in selection changed handler: ${e.message}`);
        }
      },
    });

    // Update U-turn panel when turns change
    wmeSDK.Events.on({
      eventName: 'wme-after-undo',
      eventHandler: async () => {
        await updateUTurnPanel();
        if (typeof updateLaneChipHighlight === 'function') {
          await updateLaneChipHighlight();
        }
      },
    });

    wmeSDK.Events.on({
      eventName: 'wme-after-edit',
      eventHandler: () => {
        scheduleUturnReconcile();
      },
    });

    // ===== AUTO-APPLY TO NEW SEGMENTS =====
    wmeSDK.Events.trackDataModelEvents({ dataModelName: 'segments' });
    let _autoApplyTimer = null;
    const _autoAppliedIds = new Set();
    wmeSDK.Events.on({
      eventName: 'wme-data-model-objects-added',
      eventHandler: async (e) => {
        try {
          if (!e || e.dataModelName !== 'segments') return;
          const options = getOptions();
          if (!options || !options.autoApplyToNewSegments) return;
          if (window.suppressAutoApply || _autoApplyInProgress) return;

          const newIds = [];
          for (const id of e.objectIds || []) {
            if (_autoAppliedIds.has(id)) continue;
            try {
              if (await wmeSDK.DataModel.isNew({ dataModelName: 'segments', objectId: id })) {
                newIds.push(id);
              }
            } catch (err) {
              // ignore
            }
          }
          if (newIds.length === 0) return;

          log(`[EZRoad] Auto-apply: new segment(s) detected: ${newIds.join(', ')}`);

          // Debounce: wait for WME to materialise the segment and select it.
          if (_autoApplyTimer) clearTimeout(_autoApplyTimer);
          _autoApplyTimer = setTimeout(async () => {
            _autoApplyTimer = null;
            try {
              const selection = await wmeSDK.Editing.getSelection();
              if (!selection || selection.objectType !== 'segment') {
                log('[EZRoad] Auto-apply: no segment selection after new segment was created, skipping');
                return;
              }
              newIds.forEach((id) => _autoAppliedIds.add(id));
              _autoApplyInProgress = true;
              window.suppressAutoApply = true;
              try {
                await handleUpdate();
              } finally {
                _autoApplyInProgress = false;
                window.suppressAutoApply = false;
              }
            } catch (err) {
              _autoApplyInProgress = false;
              window.suppressAutoApply = false;
              log(`[EZRoad] Auto-apply error: ${err.message}`);
            }
          }, 350);
        } catch (err) {
          log(`[EZRoad] Error in auto-apply handler: ${err.message}`);
        }
      },
    });

    wmeSDK.Events.on({
      eventName: 'wme-after-redo-clear',
      eventHandler: async () => {
        await updateUTurnPanel();
        if (typeof updateLaneChipHighlight === 'function') {
          await updateLaneChipHighlight();
        }
      },
    });

    // Listen for any segment data model changes (e.g., lane updates from other
    // scripts, undo of lane changes) to auto-refresh the chip highlight.
    wmeSDK.Events.on({
      eventName: 'wme-data-model-objects-changed',
      eventHandler: async (data) => {
        if (data && data.dataModelName === 'segments' && data.objectIds && data.objectIds.length > 0) {
          const selection = await wmeSDK.Editing.getSelection();
          if (selection && selection.objectType === 'segment' && selection.ids) {
            const hasMatch = data.objectIds.some((id) => selection.ids.includes(Number(id)));
            if (hasMatch && typeof updateLaneChipHighlight === 'function') {
              await updateLaneChipHighlight();
            }
          }
        }
      },
    });

    // Initialize the connection highlight layer (even if not enabled yet — segments are drawn when issues found)
    try {
      await wmeSDK.Map.addLayer({
        layerName: CONNECTION_HIGHLIGHT_LAYER,
        styleRules: [
          {
            predicate: (props) => props.featureType === 'connectionHighlight',
            style: { strokeColor: '#ff0000', strokeWidth: 25, strokeOpacity: 0.4 },
          },
        ],
      });
    } catch (e) {
      log(`Connection highlight layer init: ${e}`);
    }

    // Initialize polling if already enabled
    const options = getOptions();
    if (options.showSegmentLength || options.checkGeometryIssues || options.validateNodeConnection) {
      handleSegmentLengthToggle();
    }

    log('Segment length layer initialized');
  }
  // ===== End Segment Length Display Functionality =====

  // ===== Unified SDK Shortcut Registration =====
  // Registers every shortcut from the saved {raw, combo, keys} settings.
  // Duplicate combos among our own saved data (only possible with pre-fix legacy
  // storage) are preserved — never nulled: the earlier shortcut keeps the key, the
  // later one is registered keyless and added to _conflictBlockedKeys with a
  // warning. Keys already in use by WME or another script are handled the same way.

  /** Registers one shortcut with one candidate key string. Returns 'ok' | 'conflict' | 'error'. */
  async function registerShortcutWithKeys(def, keyString) {
    if (await wmeSDK.Shortcuts.isShortcutRegistered({ shortcutId: def.id })) {
      try { await wmeSDK.Shortcuts.deleteShortcut({ shortcutId: def.id }); } catch (e) { /* wasn't registered */ }
    }
    try {
      await wmeSDK.Shortcuts.createShortcut({
        shortcutId: def.id,
        description: def.description,
        callback: def.callback,
        shortcutKeys: keyString,
      });
      return 'ok';
    } catch (error) {
      if (String(error).indexOf('already in use') !== -1) return 'conflict';
      log('Unable to create shortcut: ' + def.id + ' - ' + error);
      return 'error';
    }
  }

  /** The key WME currently holds for one of our shortcuts (null when keyless). */
  async function registeredKeysFor(shortcutId) {
    try {
      var all = await wmeSDK.Shortcuts.getAllShortcuts();
      for (var i = 0; i < all.length; i++) {
        if (all[i].shortcutId === shortcutId) return all[i].shortcutKeys || null;
      }
    } catch (e) { /* ignore */ }
    return null;
  }

  async function keyWasBound(shortcutId, keyString) {
    var held = await registeredKeysFor(shortcutId);
    if (!held) return false;
    if (!_KC) return true;
    var want = _KC.toRaw(keyString);
    var got = _KC.toRaw(held);
    if (want === null || got === null) return true;
    return got === want;
  }

  async function initializeSDKShortcuts() {
    if (!wmeSDK?.Shortcuts || !_sdkShortcutDefs) return;

    var opts = getOptions();
    if (!opts.sdkShortcuts) opts.sdkShortcuts = {};

    // Normalize all saved values
    for (var j = 0; j < _sdkShortcutDefs.length; j++) {
      var sd = _sdkShortcutDefs[j];
      opts.sdkShortcuts[sd.settingsKey] = _normalizeShortcut(opts.sdkShortcuts[sd.settingsKey]);
    }

    var taken = {}; // combo -> settingsKey
    var conflictMsgs = [];
    for (var m = 0; m < _sdkShortcutDefs.length; m++) {
      var defM = _sdkShortcutDefs[m];
      var comboM = opts.sdkShortcuts[defM.settingsKey]?.combo || null;
      if (!comboM) continue;
      if (taken[comboM] !== undefined) {
        _conflictBlockedKeys.add(defM.settingsKey);
        conflictMsgs.push(defM.description + ' (' + comboM + ')');
      } else {
        taken[comboM] = defM.settingsKey;
      }
    }

    var boundCount = 0;
    var keptCount = 0;
    var unassignedCount = 0;
    var blockedCount = 0;
    var failedToBind = [];

    for (var k = 0; k < _sdkShortcutDefs.length; k++) {
      var shortcutDef = _sdkShortcutDefs[k];
      var saved = opts.sdkShortcuts[shortcutDef.settingsKey] || {};

      if (_conflictBlockedKeys.has(shortcutDef.settingsKey)) {
        await registerShortcutWithKeys(shortcutDef, null);
        blockedCount++;
        continue;
      }

      if (_isAssignableKeyString(saved.combo) && (await wmeSDK.Shortcuts.isShortcutRegistered({ shortcutId: shortcutDef.id }))) {
        var held = await registeredKeysFor(shortcutDef.id);
        if (held && (_KC ? _KC.equals(held, saved.combo) : held === saved.combo)) {
          keptCount++;
          continue;
        }
      }

      var candidates = _shortcutKeyCandidates(saved);

      if (candidates.length === 0) {
        await registerShortcutWithKeys(shortcutDef, null); // never assigned a key
        unassignedCount++;
        continue;
      }

      var boundWith = null;
      for (var c = 0; c < candidates.length && boundWith === null; c++) {
        var outcome = await registerShortcutWithKeys(shortcutDef, candidates[c]);
        if (outcome === 'conflict') {
            _conflictBlockedKeys.add(shortcutDef.settingsKey);
          conflictMsgs.push(shortcutDef.description + ' (' + saved.combo + ')');
          await registerShortcutWithKeys(shortcutDef, null);
          break;
        }
        if (outcome === 'ok' && (await keyWasBound(shortcutDef.id, candidates[c]))) boundWith = candidates[c];
      }

      if (boundWith !== null) {
        boundCount++;
        if (boundWith !== saved.combo) {
          log('[Shortcut] ' + shortcutDef.settingsKey + ': display form '
            + JSON.stringify(saved.combo) + ' did not bind, using ' + JSON.stringify(boundWith));
          }
        } else {
        await registerShortcutWithKeys(shortcutDef, null);
        var reportedHeld = await registeredKeysFor(shortcutDef.id);
        failedToBind.push(shortcutDef.settingsKey + ' (tried ' + JSON.stringify(candidates)
          + ', SDK reports ' + JSON.stringify(reportedHeld) + ')');
      }
    }

    log('Shortcut keys registered: ' + boundCount + ' bound, ' + keptCount + ' left as-is, '
      + unassignedCount + ' unassigned'
      + (blockedCount > 0 ? ', ' + blockedCount + ' preserved (key in use)' : '')
      + (failedToBind.length > 0 ? ', ' + failedToBind.length + ' FAILED' : ''));
    if (failedToBind.length > 0) {
      console.warn(`${scriptName}: shortcuts whose saved key could not be bound:\n  ` + failedToBind.join('\n  '));
    }

    saveOptions(opts);
    if (conflictMsgs.length > 0) {
      try {
        WazeToastr.Alerts.warning(scriptName, 'Shortcut conflict: ' + conflictMsgs.join(', ') + ' could not be assigned a key. Resolve it in WME Settings → Keyboard Shortcuts.', false, false, 8000);
      } catch (e) {
        console.warn(scriptName + ' WazeToastr.Alerts.warning failed:', e);
      }
      log('Shortcut conflicts preserved (key not assigned): ' + conflictMsgs.join(', '));
    }
    log('SDK shortcuts initialized (' + _sdkShortcutDefs.length + ' total)');
  }

  let _checkingShortcuts = false;
  async function checkSDKShortcutsChanged() {
    if (!wmeSDK?.Shortcuts || !_sdkShortcutDefs || _checkingShortcuts) return;
    _checkingShortcuts = true;
    try {
      var shortcuts = await wmeSDK.Shortcuts.getAllShortcuts();
    var opts = getOptions();
    if (!opts.sdkShortcuts) opts.sdkShortcuts = {};

    // Pass 1: our shortcuts' SDK-reported state + combo index (for stale dupes)
    var sdkState = {};  // settingsKey -> { combo, shortcutKeys }
    var comboKeys = {}; // combo -> [settingsKey]
    for (var i = 0; i < shortcuts.length; i++) {
      var shortcut = shortcuts[i];
      var matchingDef = null;
      for (var j = 0; j < _sdkShortcutDefs.length; j++) {
        if (_sdkShortcutDefs[j].id === shortcut.shortcutId) {
          matchingDef = _sdkShortcutDefs[j];
          break;
        }
      }
      if (!matchingDef) continue;
      var normalized = _normalizeShortcut(shortcut.shortcutKeys);
      var settingsKey = matchingDef.settingsKey;
      sdkState[settingsKey] = { combo: normalized.combo, shortcutKeys: shortcut.shortcutKeys };
      if (normalized.combo) {
        (comboKeys[normalized.combo] = comboKeys[normalized.combo] || []).push(settingsKey);
      }
    }

    // Pass 2: detect which of our shortcuts changed (updated or cleared)
    var changedKeys = [];
    for (var settingsKey in sdkState) {
      var savedCombo = opts.sdkShortcuts[settingsKey]?.combo || null;
      var sdkCombo = sdkState[settingsKey].combo || null;

      if (_conflictStaleKeys.has(settingsKey)) {
        if (sdkCombo === _conflictStaleKeys.get(settingsKey)) continue;
          _conflictStaleKeys.delete(settingsKey);
      }

      if (_conflictBlockedKeys.has(settingsKey)) {
          if (sdkCombo === null) continue;
          _conflictBlockedKeys.delete(settingsKey);
      }

      if (savedCombo !== sdkCombo) {
        changedKeys.push(settingsKey);
      }
    }

      // Pass 3: resolve stale duplicates (pre-v2.377 WME SDK bug workaround)
    var changed = false;
    for (var combo in comboKeys) {
      var keys = comboKeys[combo];
      if (keys.length < 2) continue;
      var changedMembers = [];
      for (var k = 0; k < keys.length; k++) {
        if (changedKeys.indexOf(keys[k]) !== -1) changedMembers.push(keys[k]);
      }
        if (changedMembers.length !== 1) continue;
      var newHolder = changedMembers[0];
      for (var k2 = 0; k2 < keys.length; k2++) {
        var staleKey = keys[k2];
        if (staleKey === newHolder) continue;
        if (_conflictBlockedKeys.has(staleKey)) continue;
          if (_conflictStaleKeys.has(staleKey)) continue;
        opts.sdkShortcuts[staleKey] = { raw: null, combo: null, keys: null };
        _conflictStaleKeys.set(staleKey, combo);
        changed = true;
        log('SDK bug workaround: cleared stale key for ' + staleKey + ' (getAllShortcuts() still reports "' + combo + '")');
      }
    }

    if (!changed && changedKeys.length === 0) return;

    var sdkDump = [];
    for (var z = 0; z < shortcuts.length; z++) {
      var sz = shortcuts[z];
      var defZ = null;
      for (var y = 0; y < _sdkShortcutDefs.length; y++) {
        if (_sdkShortcutDefs[y].id === sz.shortcutId) {
          defZ = _sdkShortcutDefs[y];
          break;
        }
      }
      if (!defZ) continue;
      sdkDump.push(defZ.settingsKey + '="' + sz.shortcutKeys + '"');
    }
    log('getAllShortcuts() (native UI state): ' + sdkDump.join(', '));

      // Pass 4: sync the genuinely-changed keys
    for (var a = 0; a < shortcuts.length; a++) {
      var sc = shortcuts[a];
      var defA = null;
      for (var b = 0; b < _sdkShortcutDefs.length; b++) {
        if (_sdkShortcutDefs[b].id === sc.shortcutId) {
          defA = _sdkShortcutDefs[b];
        break;
      }
    }
      if (!defA) continue;
      if (changedKeys.indexOf(defA.settingsKey) === -1) continue;
        if (_conflictStaleKeys.has(defA.settingsKey)) continue;
      opts.sdkShortcuts[defA.settingsKey] = _normalizeShortcut(sc.shortcutKeys);
      log('SDK → localStorage: ' + defA.settingsKey + ' = "' + sc.shortcutKeys + '" → ' + JSON.stringify(opts.sdkShortcuts[defA.settingsKey]));
    }

    // Pass 5: persist and notify
    saveOptions(opts);
    try {
        WazeToastr.Alerts.success(scriptName, 'Saving keyboard shortcuts for ' + scriptName, false, false, 3000);
      } catch (e) {
      console.warn(scriptName + ' WazeToastr.Alerts failed:', e);
      }
    log('SDK shortcut changes saved.');
    } finally {
      _checkingShortcuts = false;
    }
  }

  // ===== New Feature: One-click Geometry Fix =====

  async function fixVisibleGeometryIssues() {
    const options = getOptions();
    if (!options.checkGeometryIssues) {
      if (WazeToastr?.Alerts) WazeToastr.Alerts.info(`${scriptName}`, 'Please enable "Check Geometry issues" in settings first.');
      else alert('Please enable "Check Geometry issues" in EZRoad Mod settings first.');
      return;
    }

    if (!(await wmeSDK.Editing.isEditingAllowed())) {
      if (WazeToastr?.Alerts) WazeToastr.Alerts.warning(`${scriptName}`, 'Editing is not currently allowed.');
      return;
    }

    const [allSegments, extent] = await Promise.all([
      wmeSDK.DataModel.Segments.getAll(),
      wmeSDK.Map.getMapExtent(),
    ]);
    if (!extent) return;
    const mapBounds = { west: extent[0], south: extent[1], east: extent[2], north: extent[3] };

    let fixedCount = 0;
    let skippedPerm = 0;
    let errors = 0;
    let totalIssueCount = 0;

    // Filter for segments with issues in view
    const segmentsToFix = allSegments.filter((segment) => {
      if (!segment.geometry) return false;
      if (segment.junctionId !== null) return false;

      const result = checkGeometryNodePlacement(segment, options.geometryIssueThreshold);
      if (!result.hasIssue) return false;

      const visibleIssues = result.details.filter(
        (issue) =>
          issue.coordinates[0] >= mapBounds.west &&
          issue.coordinates[0] <= mapBounds.east &&
          issue.coordinates[1] >= mapBounds.south &&
          issue.coordinates[1] <= mapBounds.north
      );

      if (visibleIssues.length > 0) {
        totalIssueCount += visibleIssues.length;
        return true;
      }
      return false;
    });

    if (segmentsToFix.length === 0) {
      if (WazeToastr?.Alerts) WazeToastr.Alerts.error(`${scriptName}`, 'No visible geometry issues to fix.');
      else alert('No visible geometry issues to fix.');
      return;
    }

    const performFix = async () => {
      let fixedIssueCount = 0;
      for (const segment of segmentsToFix) {
        try {
          if (!(await wmeSDK.DataModel.Segments.hasPermissions({ segmentId: segment.id, permission: 'EDIT_GEOMETRY' }))) {
            skippedPerm++;
            continue;
          }

          const result = checkGeometryNodePlacement(segment, options.geometryIssueThreshold);
          if (!result.hasIssue) continue;

          const idxToRemove = new Set(result.details.map((d) => d.nodeIndex));
          const oldCoords = segment.geometry.coordinates;
          const newCoords = oldCoords.filter((_, i) => !idxToRemove.has(i));

          if (newCoords.length < 2) continue;

          await wmeSDK.DataModel.Segments.updateSegment({
            segmentId: segment.id,
            geometry: {
              type: 'LineString',
              coordinates: newCoords,
            },
          });
          fixedCount++;
          fixedIssueCount += result.details.length;
        } catch (e) {
          console.error('Failed to fix segment', segment.id, e);
          errors++;
        }
      }

      const notes = [];
      if (skippedPerm > 0) notes.push(`${skippedPerm} skipped (no permission)`);
      if (errors > 0) notes.push(`${errors} errors`);
      const suffix = notes.length > 0 ? ` (${notes.join(', ')})` : '';
      const msg = fixedIssueCount === fixedCount
        ? `Fixed ${fixedCount} segments.${suffix}`
        : `Fixed ${fixedCount} segments with ${fixedIssueCount} geometry node issues.${suffix}`;
      if (WazeToastr?.Alerts) WazeToastr.Alerts.success(`${scriptName}`, msg);
      else alert(msg);

      await rebuildSegmentLengthDisplay();
    };

    const confirmMsg = totalIssueCount === segmentsToFix.length ? `Found ${segmentsToFix.length} segments with geometry issues. Fix them now?` : `Found ${segmentsToFix.length} segments with ${totalIssueCount} geometry node issues. Fix them now?`;

    if (WazeToastr?.Alerts?.confirm) {
      WazeToastr.Alerts.confirm(`${scriptName}`, confirmMsg, performFix, null, 'Fix', 'Cancel');
    } else if (confirm(confirmMsg)) {
      await performFix();
    }
  }

  async function addGeometryFixButton() {
    const options = getOptions();

    // Check user rank - only show for L3 and above (rank >= 2 in SDK)
    let userInfo = null;
    try {
      userInfo = await wmeSDK.State.getUserInfo();
    } catch (e) {
      userInfo = null;
    }
    if (!userInfo || userInfo.rank < UserRankRequiredForGeometryFix - 1) {
      const existingWrapper = document.getElementById('ezroad-geometry-wrapper');
      if (existingWrapper) existingWrapper.remove();
      return;
    }

    const prefsItem = document.querySelector('wz-navigation-item[data-for="prefs"]');
    let bugBtn = document.getElementById('ezroad-fix-geometry-btn');

    if (bugBtn) {
      const existingWrapper = document.getElementById('ezroad-geometry-wrapper');
      if (existingWrapper) existingWrapper.style.display = options.checkGeometryIssues ? 'flex' : 'none';
      return;
    }

    if (!prefsItem) return;

      const wrapper = document.createElement('div');
      wrapper.id = 'ezroad-geometry-wrapper';
      wrapper.style.cssText = `display: ${options.checkGeometryIssues ? 'flex' : 'none'}; justify-content: center; align-items: center; padding-top: 12px; padding-bottom: 12px; height: auto;`;

    bugBtn = document.createElement('wz-button');
    bugBtn.color = 'text';
    bugBtn.size = 'sm';
    bugBtn.id = 'ezroad-fix-geometry-btn';
    bugBtn.type = 'button';

    bugBtn.innerHTML = `
        <i class="w-icon w-icon-bug-fill" id="ezroad-bug-icon" style="color: #33CCFF" title="Auto-fix geometry nodes near endpoints"></i>
        <wz-notification-indicator value="0" id="ezroad-geometry-error-count" class="counter" style="display: none;"></wz-notification-indicator>
     `;

    bugBtn.addEventListener('click', fixVisibleGeometryIssues);

      wrapper.appendChild(bugBtn);
      prefsItem.insertAdjacentElement('afterend', wrapper);
  }

  // ===== Connection Validation Dashboard Button =====
  function addConnectionCheckButton() {
    const options = getOptions();

    const prefsItem = document.querySelector('wz-navigation-item[data-for="prefs"]');
    let connBtn = document.getElementById('ezroad-connection-btn');

    if (connBtn) {
      // Update visibility on the wrapper
      const existingWrapper = document.getElementById('ezroad-connection-wrapper');
      if (existingWrapper) existingWrapper.style.display = options.validateNodeConnection ? 'flex' : 'none';
      return;
    }

    if (!prefsItem) return;

      const wrapper = document.createElement('div');
      wrapper.id = 'ezroad-connection-wrapper';
      wrapper.style.cssText = `display: ${options.validateNodeConnection ? 'flex' : 'none'}; justify-content: center; align-items: center; padding-top: 12px; padding-bottom: 12px; height: auto;`;

      connBtn = document.createElement('wz-button');
      connBtn.color = 'text';
      connBtn.size = 'sm';
      connBtn.id = 'ezroad-connection-btn';
      connBtn.type = 'button';

      connBtn.innerHTML = `
        <i class="w-icon w-icon-avoid-highways" id="ezroad-connection-icon" style="color: #33CCFF" title="Validation: disconnected nodes near other segments"></i>
        <wz-notification-indicator value="0" id="ezroad-connection-error-count" class="counter" style="display: none;"></wz-notification-indicator>
      `;

      wrapper.appendChild(connBtn);
    // Insert after prefs (next to the geometry button)
      prefsItem.insertAdjacentElement('afterend', wrapper);
    }

  // ===== Segment Splitter Feature =====
  // Uses only official WME SDK APIs:
  //   - Editing.lockEditing() / releaseEditingLock() for exclusive edit mode
  //   - Map.getMapViewportElement() + getLonLatFromMapPixel() for mouse → geo coords
  //   - Map.addLayer() / addFeaturesToLayer() / removeAllFeaturesFromLayer() / removeLayer()
  //   - DataModel.Segments.splitSegment({ segmentId, splitPoint: Point })
  //   - Events.on() returns an unsubscribe fn (stored and called on exit)

  const SPLIT_LAYER_NAME = 'EZRoadMod.segmentSplit';
  let splitEditingLock = null;
  let splitEntering = false;
  let splitViewportEl = null;
  let splitSegmentToSplit = null;
  let splitMouseDownPoint = null;
  let splitLastMouseMovePoint = null;
  let splitUnsubZoom = null;
  let splitUnsubMoveEnd = null;
  let splitPreviewFrameRequest = null;
  let splitVisibleSegments = null; // cached per zoom/pan — rebuilt only when map extent changes

  function segmentOverlapsBounds(seg, west, south, east, north) {
    const coords = seg?.geometry?.coordinates;
    if (!coords || coords.length < 2) return false;
    try {
      const [minLon, minLat, maxLon, maxLat] = turf.bbox(seg.geometry);
      return !(maxLon < west || minLon > east || maxLat < south || minLat > north);
    } catch (e) {
      return false;
    }
  }

  function isSplittableSegmentSync(seg) {
    const coords = seg?.geometry?.coordinates;
    if (!coords || coords.length < 2) return false;
        if (seg.hasClosures) return false;
        if (seg.fromNodeId == null || seg.toNodeId == null) return false;
    return true;
  }

  async function isSplittableSegment(seg) {
    if (!isSplittableSegmentSync(seg)) return false;
    try {
      return await wmeSDK.DataModel.Segments.hasPermissions({ segmentId: seg.id });
    } catch (ex) {
      return false;
    }
  }

  async function rebuildSplitSegmentCache() {
    try {
      const [[west, south, east, north], allSegs] = await Promise.all([
        wmeSDK.Map.getMapExtent(),
        wmeSDK.DataModel.Segments.getAll(),
      ]);
      const candidates = allSegs.filter(
        (seg) => isSplittableSegmentSync(seg) && segmentOverlapsBounds(seg, west, south, east, north)
      );
      const permFlags = await Promise.all(
        candidates.map((seg) =>
          wmeSDK.DataModel.Segments.hasPermissions({ segmentId: seg.id }).catch(() => false)
        )
      );
      splitVisibleSegments = candidates.filter((_, idx) => permFlags[idx]);
    } catch (ex) {
      splitVisibleSegments = [];
    }
  }

  const splitKeyDown = (e) => { if (e.key === 'Escape') exitSplitMode(); };

  const splitOnMouseMove = async (e) => {
    try {
      const vp = splitViewportEl || (await wmeSDK.Map.getMapViewportElement());
      if (!vp || !splitEditingLock) return;
      const rect = vp.getBoundingClientRect();
      const lonLat = await wmeSDK.Map.getLonLatFromMapPixel({ x: e.clientX - rect.left, y: e.clientY - rect.top });
      if (!lonLat || !splitEditingLock) return;
      splitLastMouseMovePoint = lonLat;
      if (splitPreviewFrameRequest) return;
      splitPreviewFrameRequest = requestAnimationFrame(() => {
        splitPreviewFrameRequest = null;
        drawSplitPreview(splitLastMouseMovePoint);
      });
    } catch (ex) {}
  };

  const splitOnMouseDown = async (e) => {
    try {
      const vp = splitViewportEl || (await wmeSDK.Map.getMapViewportElement());
      if (!vp || !splitEditingLock) return;
      const rect = vp.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;
      const lonLat = await wmeSDK.Map.getLonLatFromMapPixel({ x, y });
      if (!lonLat) return;
      splitMouseDownPoint = { lon: lonLat.lon, lat: lonLat.lat, x, y };
    } catch (ex) {}
  };

  const splitOnMouseUp = async (e) => {
    if (!splitSegmentToSplit || !splitMouseDownPoint) return;
    try {
      const vp = splitViewportEl || (await wmeSDK.Map.getMapViewportElement());
      if (!vp) return;
      const rect = vp.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;
      if (Math.abs(splitMouseDownPoint.x - x) + Math.abs(splitMouseDownPoint.y - y) > 5) return;
      const segToSplit = splitSegmentToSplit;
      const clickPoint = splitMouseDownPoint;
      await exitSplitMode();
      await performSplit(segToSplit, clickPoint);
    } catch (ex) {}
  };

  const splitOnZoomChanged = async () => {
    await rebuildSplitSegmentCache();
    try { await wmeSDK.Map.removeAllFeaturesFromLayer({ layerName: SPLIT_LAYER_NAME }); } catch (ex) {}
    if (splitLastMouseMovePoint && splitEditingLock) await drawSplitPreview(splitLastMouseMovePoint);
  };

  const splitOnMoveEnd = async () => {
    await rebuildSplitSegmentCache();
  };

  async function drawSplitPreview(lonLat) {
    if (!lonLat || !splitEditingLock) return;
    const mousePoint = turf.point([lonLat.lon, lonLat.lat]);
    let closest = { segment: null, details: null };
    let shortest = Infinity;
    const segments = splitVisibleSegments || [];
    segments.forEach((seg) => {
      try {
        const details = turf.nearestPointOnLine(seg.geometry, mousePoint, { units: 'meters' });
        if (details.properties.dist < shortest) {
          closest = { segment: seg, details };
          shortest = details.properties.dist;
        }
      } catch (ex) {}
    });
    try { await wmeSDK.Map.removeAllFeaturesFromLayer({ layerName: SPLIT_LAYER_NAME }); } catch (ex) {}
    if (!closest.segment || !splitEditingLock) return;
    splitSegmentToSplit = closest.segment;
    const pointOnLine = closest.details;
    try {
      await wmeSDK.Map.addFeaturesToLayer({
        layerName: SPLIT_LAYER_NAME,
        features: [
          {
            type: 'Feature',
            id: `pointCut_${splitSegmentToSplit.id}`,
            geometry: pointOnLine.geometry,
            properties: { featureType: 'splitPoint' },
          },
          {
            type: 'Feature',
            id: `lineCut_${splitSegmentToSplit.id}`,
            geometry: { type: 'LineString', coordinates: [mousePoint.geometry.coordinates, pointOnLine.geometry.coordinates] },
            properties: { featureType: 'splitLine' },
          },
        ],
      });
    } catch (ex) {}
  }

  async function enterSplitMode() {
    if (splitEditingLock || splitEntering) return;
    splitEntering = true;
    try {
      if (!(await wmeSDK.Editing.isEditingAllowed())) {
        if (WazeToastr?.Alerts) WazeToastr.Alerts.warning(scriptName, 'Editing is not currently allowed.', false, false, 3000);
        return;
      }
      await wmeSDK.Editing.clearSelection();
      splitEditingLock = await wmeSDK.Editing.lockEditing();
    try {
        await wmeSDK.Map.addLayer({
        layerName: SPLIT_LAYER_NAME,
        styleRules: [
          {
              predicate: (props) => props.featureType === 'splitPoint',
            style: { pointRadius: 6, fillColor: 'white', fillOpacity: 1, strokeColor: '#00ece3', strokeWidth: 3 },
          },
          {
              predicate: (props) => props.featureType === 'splitLine',
            style: { strokeColor: 'white', strokeDashstyle: '7 5', strokeWidth: 2 },
          },
        ],
      });
    } catch (ex) { log('[Split] addLayer error: ' + ex); }
      const vp = await wmeSDK.Map.getMapViewportElement();
      splitViewportEl = vp;
    vp.style.cursor = 'crosshair';
    vp.addEventListener('mousemove', splitOnMouseMove);
    vp.addEventListener('mousedown', splitOnMouseDown);
    vp.addEventListener('mouseup', splitOnMouseUp);
    splitUnsubZoom = wmeSDK.Events.on({ eventName: 'wme-map-zoom-changed', eventHandler: splitOnZoomChanged });
    splitUnsubMoveEnd = wmeSDK.Events.on({ eventName: 'wme-map-move-end', eventHandler: splitOnMoveEnd });
    document.body.addEventListener('keydown', splitKeyDown);
      await rebuildSplitSegmentCache();
    if (WazeToastr?.Alerts) {
      WazeToastr.Alerts.info(scriptName, 'Split Mode: hover over a segment to preview, click to split. Press <b>Esc</b> to cancel.', false, false, 4000);
      }
    } finally {
      splitEntering = false;
    }
  }

  async function exitSplitMode() {
    if (!splitEditingLock) return;
    const lockToRelease = splitEditingLock;
    splitEditingLock = null;
    try {
      const vp = splitViewportEl || (await wmeSDK.Map.getMapViewportElement());
      if (vp) {
      vp.style.cursor = '';
      vp.removeEventListener('mousemove', splitOnMouseMove);
      vp.removeEventListener('mousedown', splitOnMouseDown);
      vp.removeEventListener('mouseup', splitOnMouseUp);
      }
    } catch (ex) {}
    splitViewportEl = null;
    if (splitUnsubZoom) { splitUnsubZoom(); splitUnsubZoom = null; }
    if (splitUnsubMoveEnd) { splitUnsubMoveEnd(); splitUnsubMoveEnd = null; }
    if (splitPreviewFrameRequest) { cancelAnimationFrame(splitPreviewFrameRequest); splitPreviewFrameRequest = null; }
    document.body.removeEventListener('keydown', splitKeyDown);
    try {
      await wmeSDK.Editing.releaseEditingLock({ lockId: lockToRelease });
    } catch (ex) {}
    try {
      await wmeSDK.Map.removeAllFeaturesFromLayer({ layerName: SPLIT_LAYER_NAME });
      await wmeSDK.Map.removeLayer({ layerName: SPLIT_LAYER_NAME });
    } catch (ex) {}
    splitSegmentToSplit = null;
    splitMouseDownPoint = null;
    splitLastMouseMovePoint = null;
    splitVisibleSegments = null;
  }

  async function performSplit(segment, mapPoint) {
    if (!segment) return;
    try {
      const mousePoint = turf.point([mapPoint.lon, mapPoint.lat]);
      const splitPoint = turf.nearestPointOnLine(segment.geometry, mousePoint, { units: 'meters' }).geometry;
      await wmeSDK.DataModel.Segments.splitSegment({ segmentId: segment.id, splitPoint });
      if (WazeToastr?.Alerts) WazeToastr.Alerts.success(scriptName, 'Segment split!', false, false, 2000);
    } catch (ex) {
      console.error(`[${scriptName}] Split failed:`, ex);
      if (WazeToastr?.Alerts) WazeToastr.Alerts.error(scriptName, 'Split failed: ' + ex.message);
    }
  }

  async function toggleSplitMode() {
    if (splitEditingLock) {
      await exitSplitMode();
      return;
    }
    const sel = await wmeSDK.Editing.getSelection();
    if (sel?.objectType === 'segment' && sel.ids.length > 0) {
      if (!(await wmeSDK.Editing.isEditingAllowed())) {
        if (WazeToastr?.Alerts) WazeToastr.Alerts.warning(scriptName, 'Editing is not currently allowed.', false, false, 3000);
        return;
      }
      let cutCount = 0;
      for (const segId of sel.ids) {
        const seg = await wmeSDK.DataModel.Segments.getById({ segmentId: segId });
        if (!seg || seg.junctionId || !(await isSplittableSegment(seg))) continue;
        const geo = seg.geometry;
        let splitCoord;
        if (geo.coordinates.length === 2) {
          splitCoord = [
            (geo.coordinates[0][0] + geo.coordinates[1][0]) / 2,
            (geo.coordinates[0][1] + geo.coordinates[1][1]) / 2,
          ];
        } else {
          splitCoord = geo.coordinates[Math.ceil(geo.coordinates.length / 2 - 1)];
        }
        try {
          const result = await wmeSDK.DataModel.Segments.splitSegment({
            segmentId: seg.id,
            splitPoint: turf.point(splitCoord).geometry,
          });
          if (result) cutCount++;
        } catch (ex) { console.error(`[${scriptName}] Auto-split failed for ${seg.id}:`, ex); }
      }
      if (cutCount > 0) {
        if (WazeToastr?.Alerts) WazeToastr.Alerts.success(scriptName, `${cutCount} segment${cutCount === 1 ? '' : 's'} split`, false, false, 2500);
      } else {
        if (WazeToastr?.Alerts) WazeToastr.Alerts.warning(scriptName, 'Selected segment(s) could not be split', false, false, 3000);
      }
    } else {
      await enterSplitMode();
    }
  }

  // ===== End Segment Splitter Feature =====
  
  // ===== Lane Count Update Buttons =====
  async function handleLaneCountUpdate(segmentIds, laneCount) {
    if (!segmentIds || segmentIds.length === 0) {
      log('[LaneCount] No segments to update');
      return;
    }

    if (!(await wmeSDK.Editing.isEditingAllowed())) {
      if (WazeToastr?.Alerts) {
        WazeToastr.Alerts.warning(`${scriptName}`, 'Editing is not currently allowed.', false, false, 2500);
      }
      return;
    }
    
    let successCount = 0;
    const totalCount = segmentIds.length;
    
    for (const id of segmentIds) {
      try {
        const seg = await wmeSDK.DataModel.Segments.getById({ segmentId: id });
        if (!seg) {
          log(`[LaneCount] Segment ${id} not found`);
          continue;
        }
        await wmeSDK.DataModel.Segments.updateSegment({
          segmentId: id,
          fromLanesInfo: laneCount > 0 ? { numberOfLanes: laneCount, laneWidth: null } : null,
          toLanesInfo: laneCount > 0 ? { numberOfLanes: laneCount, laneWidth: null } : null,
        });
        successCount++;
        log(`[LaneCount] Set numberOfLanes=${laneCount} for segment ${id} (road width)`);
      } catch (e) {
        log(`[LaneCount] Error updating segment ${id}: ${e.message}`);
      }
    }
    
    if (WazeToastr?.Alerts) {
      if (successCount === totalCount) {
        WazeToastr.Alerts.success(`${scriptName}`, `Road width set to ${laneCount} lane(s) for ${successCount} segment(s).`, false, false, 2000);
      } else if (successCount > 0) {
        WazeToastr.Alerts.warning(`${scriptName}`, `Road width set to ${laneCount} lane(s) for ${successCount}/${totalCount} segment(s).`, false, false, 3000);
      } else {
        WazeToastr.Alerts.error(`${scriptName}`, 'Failed to update road width.', false, false, 3000);
      }
    }
  }

  function addLaneCountButtons() {
    const options = getOptions();
    if (!options.updateLanes) {
      const existing = document.getElementById('ezroad-lane-buttons');
      if (existing) existing.remove();
      return;
    }
    
    if (document.getElementById('ezroad-lane-buttons')) return;
    
    const editGeneral = document.querySelector('#segment-edit-general');
    if (!editGeneral) return;
    
    const routingControl =
      editGeneral.querySelector('.controls.roadDetailsFlags--h4KVD') ||
      editGeneral.querySelector('.controls[class*="roadDetailsFlags"]') ||
      editGeneral.querySelector('.routing-road-type-control');
    if (!routingControl) return;
    
    const container = document.createElement('div');
    container.id = 'ezroad-lane-buttons';
    container.className = 'ezroad-lane-buttons-container';
    
    const label = document.createElement('span');
    label.className = 'ezroad-lane-label';
    label.textContent = 'Lanes:';
    container.appendChild(label);
    
    const mixedChip = document.createElement('wz-checkable-chip');
    mixedChip.className = 'ezroad-lane-chip';
    mixedChip.textContent = 'Multiple';
    mixedChip.setAttribute('size', 'md');
    mixedChip.setAttribute('value', 'MIXED');
    mixedChip.setAttribute('read-only', '');
    mixedChip.setAttribute('title', 'No of Lane Road width');
    mixedChip.style.display = 'none';
    container.appendChild(mixedChip);
    
    for (let i = 0; i <= 8; i++) {
      const chip = document.createElement('wz-checkable-chip');
      chip.className = 'ezroad-lane-chip';
      chip.textContent = String(i);
      chip.setAttribute('size', 'md');
      chip.setAttribute('value', String(i));
      chip.setAttribute('title', 'No of Lane Road width');
      
      chip.addEventListener('click', async () => {
        const selection = await wmeSDK.Editing.getSelection();
        if (!selection || selection.objectType !== 'segment' || !selection.ids || selection.ids.length === 0) {
          if (WazeToastr?.Alerts) {
            WazeToastr.Alerts.warning(`${scriptName}`, 'No segments selected.', false, false, 2000);
          }
          return;
        }
        await handleLaneCountUpdate(selection.ids, i);
        
        setTimeout(async () => {
          try {
            const currentSelection = await wmeSDK.Editing.getSelection();
            if (currentSelection && currentSelection.objectType === 'segment') {
              await wmeSDK.Editing.clearSelection();
              await wmeSDK.Editing.setSelection({ selection: currentSelection });
            }
          } catch (e) {
            log(`[LaneCount] Reselect error: ${e.message}`);
          }
        }, 50);
      });
      
      container.appendChild(chip);
    }
    
    routingControl.parentNode.insertBefore(container, routingControl.nextSibling);
    
    updateLaneChipHighlight();
    
    log('[LaneCount] Lane count buttons added to edit panel');
  }

  async function updateLaneChipHighlight() {
    const container = document.getElementById('ezroad-lane-buttons');
    if (!container) return;
    
    const selection = await wmeSDK.Editing.getSelection();
    if (!selection || selection.objectType !== 'segment' || !selection.ids || selection.ids.length === 0) {
      return;
    }
    
    function getLaneCount(seg) {
      if (seg.fromLanesInfo && seg.fromLanesInfo.numberOfLanes !== null && seg.fromLanesInfo.numberOfLanes !== undefined) {
        return seg.fromLanesInfo.numberOfLanes;
      }
      if (seg.toLanesInfo && seg.toLanesInfo.numberOfLanes !== null && seg.toLanesInfo.numberOfLanes !== undefined) {
        return seg.toLanesInfo.numberOfLanes;
      }
      return 0;
    }
    
    let uniqueCounts = new Set();
    let targetLaneCount = null;
    let isMixed = false;
    
    for (let id of selection.ids) {
      const seg = await wmeSDK.DataModel.Segments.getById({ segmentId: id });
      if (!seg) continue;
      const count = getLaneCount(seg);
      uniqueCounts.add(count);
      if (targetLaneCount === null) targetLaneCount = count;
    }
    
    if (uniqueCounts.size > 1) {
      isMixed = true;
    }
    
    container.querySelectorAll('wz-checkable-chip.ezroad-lane-chip').forEach((c) => c.removeAttribute('checked'));
    
    const mixedChip = container.querySelector('wz-checkable-chip.ezroad-lane-chip[value="MIXED"]');
    
    if (isMixed) {
      if (mixedChip) {
        mixedChip.style.display = '';
        mixedChip.setAttribute('checked', '');
      }
    } else {
      if (mixedChip) mixedChip.style.display = 'none';
      
      if (targetLaneCount !== null && targetLaneCount >= 0 && targetLaneCount <= 8) {
        const targetChip = container.querySelector(`wz-checkable-chip.ezroad-lane-chip[value="${targetLaneCount}"]`);
        if (targetChip) targetChip.setAttribute('checked', '');
      }
    }
  }
  // ===== End Lane Count Update Buttons =====

  // Runs one update phase and resolves when it is done.
  //
  // HISTORY: this used to be `delayedUpdate(fn, delay)` with 100/200/450ms timers,
  // kept from a pre-SDK era where the data model needed time to settle between
  // writes. The current WME SDK (verified against beta v2.373, 2026-09-30) applies
  // Segments.updateSegment synchronously, so those arbitrary delays are no longer
  // required: the phases below are simply awaited in order, which is what the
  // timers were really buying us - a deterministic sequence, not a specific delay.
  //
  // A 0ms timeout (not a direct call) is still used so each phase runs on its own
  // macrotask and the ordering is explicit even if a phase throws.
  const runPhase = (updateFn) => {
    return new Promise((resolve) => {
      setTimeout(async () => {
        try {
          await updateFn();
        } catch (e) {
          console.error(`[${scriptName}] Update phase failed:`, e);
        }
        resolve();
      }, 0);
    });
  };

  // Waits `ms` for WME to materialise state that the SDK does not report yet
  // (e.g. a brand-new segment created by addSegment). Only for genuine async gaps,
  // NOT for sequencing - use runPhase()/await for that.
  const settle = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  async function getHighestSegLock(segID) {
    const allSegs = await wmeSDK.DataModel.Segments.getAll();
    const segById = new Map();
    const segsByNode = new Map();

    for (const s of allSegs) {
      segById.set(s.id, s);
      if (s.fromNodeId != null) {
        if (!segsByNode.has(s.fromNodeId)) segsByNode.set(s.fromNodeId, []);
        segsByNode.get(s.fromNodeId).push(s);
      }
      if (s.toNodeId != null) {
        if (!segsByNode.has(s.toNodeId)) segsByNode.set(s.toNodeId, []);
        segsByNode.get(s.toNodeId).push(s);
      }
    }

    const segObj = segById.get(segID) || (await wmeSDK.DataModel.Segments.getById({ segmentId: segID }));
    if (!segObj) {
      console.warn(`[${scriptName}] Segment object with ID ${segID} not found in DataModel.Segments.`);
      return 0; // Default 0-based lock rank (L1) if segment not found
    }
    const segType = segObj.roadType;
    const checkedSegs = new Set();
    let forwardLock = null;
    let reverseLock = null;

    function processForNode(forwardID) {
      checkedSegs.add(forwardID);
      const seg = segById.get(forwardID);
      if (!seg || !seg.toNodeId) return forwardLock ?? 0;

      const nodeSegs = segsByNode.get(seg.toNodeId) || [];
      for (const conSegObj of nodeSegs) {
        if (!conSegObj || conSegObj.id === forwardID) continue;
        if (conSegObj.roadType !== segType) {
          forwardLock = Math.max(conSegObj.lockRank ?? 0, forwardLock ?? 0);
        } else if (!checkedSegs.has(conSegObj.id)) {
            const tempRank = processForNode(conSegObj.id);
            forwardLock = Math.max(tempRank ?? 0, forwardLock ?? 0);
        }
      }
      return forwardLock ?? 0;
    }

    function processRevNode(reverseID) {
      checkedSegs.add(reverseID);
      const seg = segById.get(reverseID);
      if (!seg || !seg.fromNodeId) return reverseLock ?? 0;

      const nodeSegs = segsByNode.get(seg.fromNodeId) || [];
      for (const conSegObj of nodeSegs) {
        if (!conSegObj || conSegObj.id === reverseID) continue;
        if (conSegObj.roadType !== segType) {
          reverseLock = Math.max(conSegObj.lockRank ?? 0, reverseLock ?? 0);
        } else if (!checkedSegs.has(conSegObj.id)) {
            const tempRank = processRevNode(conSegObj.id);
            reverseLock = Math.max(tempRank ?? 0, reverseLock ?? 0);
        }
      }
      return reverseLock ?? 0;
    }

    const calculatedLock = Math.max(processForNode(segID), processRevNode(segID));
    return Math.min(calculatedLock, 5); // Limit to L6 (0-based UserRank 5)
  }

  async function pushCityNameAlert(cityId, alertMessageParts) {
    let cityName = '';
    if (cityId) {
      try {
        const city = await wmeSDK.DataModel.Cities.getById({ cityId });
        cityName = city && city.name !== undefined ? city.name : '';
      } catch (e) {
        log(`[${scriptName}] Error getting city name for cityId ${cityId}: ${e}`);
        cityName = '';
      }
    }
    alertMessageParts.push(`City Name: <b>${cityName || 'None'}</b>`);
  }

  // Helper: Returns true if the roadType is non-drivable (Footpath, Pedestrianised Area, Stairway, Ferry, Railway, Runway)
  // Uses the pre-populated SDK isRoadTypeDrivable map so checks remain synchronous in async mode.
  function isNonDrivableType(roadType) {
    if (drivableByRoadType.has(roadType)) {
      return !drivableByRoadType.get(roadType);
    }
    return [5, 10, 16, 15, 18, 19].includes(roadType);
  }

  // Helper: Enable all turns at both nodes of a segment for routable road types
  async function enableAllTurnsForSegment(segmentId) {
    try {
      const seg = await wmeSDK.DataModel.Segments.getById({ segmentId });
      if (!seg || seg.isDrivable === false || isNonDrivableType(seg.roadType)) {
        log(`[${scriptName}] Skipping turn enablement for non-routable segment ${segmentId}`);
        return;
      }

      const nodes = [seg.fromNodeId, seg.toNodeId].filter((nodeId) => nodeId !== null);
      
      for (const nodeId of nodes) {
        try {
          if (!(await wmeSDK.DataModel.Turns.canEditTurnsThroughNode({ nodeId }))) {
            log(`[${scriptName}] Cannot edit turns at node ${nodeId}`);
            continue;
          }

          const turns = await wmeSDK.DataModel.Turns.getTurnsThroughNode({ nodeId });
          
          for (const turn of turns) {
            try {
              if (!turn.isAllowed) {
                await wmeSDK.DataModel.Turns.updateTurn({
                  turnId: turn.id, 
                  isAllowed: true,
                });
                log(`[${scriptName}] Enabled turn ${turn.id} at node ${nodeId}`);
              }
            } catch (turnError) {
              log(`[${scriptName}] Could not enable turn ${turn.id}: ${turnError.message}`);
            }
          }
        } catch (nodeError) {
          log(`[${scriptName}] Error processing turns at node ${nodeId}: ${nodeError.message}`);
        }
      }
      
      log(`[${scriptName}] Completed turn enablement for segment ${segmentId}`);
    } catch (error) {
      console.error(`[${scriptName}] Error enabling turns for segment ${segmentId}:`, error);
    }
  }

  // Helper: If switching between pedestrian and non-pedestrian types, delete and recreate the segment
  async function recreateSegmentIfNeeded(segmentId, targetRoadType, copyConnectedNameData) {
    const seg = await wmeSDK.DataModel.Segments.getById({ segmentId });
    if (!seg) {
      log(`[${scriptName}] Segment ${segmentId} not found`);
      return segmentId;
    }

    const currentIsPed = isNonDrivableType(seg.roadType);
    const targetIsPed = isNonDrivableType(targetRoadType);

    if (currentIsPed !== targetIsPed) {
      let swapMsg = currentIsPed
        ? 'You are about to convert a Pedestrian type segment (Footpath, Pedestrianised Area, or Stairway) to a regular street type. This will delete and recreate the segment. Continue?'
        : 'You are about to convert a regular street segment to a Pedestrian type (Footpath, Pedestrianised Area, or Stairway). This will delete and recreate the segment. Continue?';
      
      const performRecreation = async () => {
      try {
        const geometry = seg.geometry;
        const oldPrimaryStreetId = seg.primaryStreetId;
        const oldAltStreetIds = Array.isArray(seg.alternateStreetIds) ? seg.alternateStreetIds : [];
        
        log(`[${scriptName}] Deleting segment ${segmentId} for road type conversion`);
        
        try {
            await wmeSDK.DataModel.Segments.deleteSegment({ segmentId });
        } catch (ex) {
          const errorMsg = 'Segment could not be deleted. Please check for restrictions or junctions.';
          log(`[${scriptName}] Delete failed: ${ex.message}`);
          if (WazeToastr?.Alerts) {
            WazeToastr.Alerts.error(scriptName, errorMsg);
          } else {
            alert(errorMsg);
          }
          return null;
        }

        log(`[${scriptName}] Creating new segment with road type ${targetRoadType}`);
          const newSegmentId = await wmeSDK.DataModel.Segments.addSegment({ geometry, roadType: targetRoadType });
        
        if (!newSegmentId) {
          log(`[${scriptName}] Failed to create new segment`);
          if (WazeToastr?.Alerts) {
            WazeToastr.Alerts.error(scriptName, 'Failed to create new segment');
          }
          return null;
        }

        let validPrimaryStreetId = oldPrimaryStreetId;
        if (!validPrimaryStreetId) {
            let targetCity = await getTopCity();
            if (!targetCity || targetCity.isEmpty || targetCity.name === undefined) {
              targetCity = await getOrCreateEmptyCity();
            }
            const segCityId = targetCity.id;
            let blankStreet = await wmeSDK.DataModel.Streets.getStreet({
            cityId: segCityId,
            streetName: '',
          });
          if (!blankStreet) {
              blankStreet = await wmeSDK.DataModel.Streets.addStreet({
              streetName: '',
              cityId: segCityId,
            });
          }
          validPrimaryStreetId = blankStreet.id;
        }

        log(`[${scriptName}] Restoring address for new segment ${newSegmentId}`);
          await wmeSDK.DataModel.Segments.updateAddress({
          segmentId: newSegmentId,
          addressData: {
          primaryStreetId: validPrimaryStreetId,
          alternateStreetIds: oldAltStreetIds,
          },
        });

        if (copyConnectedNameData && copyConnectedNameData.primaryStreetId) {
          log(`[${scriptName}] Applying connected segment name data`);
            await wmeSDK.DataModel.Segments.updateAddress({
            segmentId: newSegmentId,
            addressData: {
            primaryStreetId: copyConnectedNameData.primaryStreetId,
            alternateStreetIds: Array.isArray(copyConnectedNameData.alternateStreetIds) ? copyConnectedNameData.alternateStreetIds : [],
            },
          });
        }

          await wmeSDK.Editing.setSelection({ selection: { ids: [newSegmentId], objectType: 'segment' } });

        if (currentIsPed && !targetIsPed) {
            settle(300).then(() => {
            log(`[${scriptName}] Enabling turns after conversion from pedestrian to routable type`);
            enableAllTurnsForSegment(newSegmentId);
            });
        }

        log(`[${scriptName}] Successfully recreated segment: ${segmentId} -> ${newSegmentId}`);
        
        const successMsg = currentIsPed 
          ? 'Segment successfully converted from Pedestrian type to regular street type!'
          : 'Segment successfully converted to Pedestrian type!';
        if (WazeToastr?.Alerts) {
          WazeToastr.Alerts.success(scriptName, successMsg, false, false, 3000);
        } else {
          alert(`${scriptName}: ${successMsg}`);
        }
        
        return newSegmentId;
      } catch (error) {
        log(`[${scriptName}] Error during segment recreation: ${error.message}`);
        console.error(`[${scriptName}] Segment recreation error:`, error);
        if (WazeToastr?.Alerts) {
          WazeToastr.Alerts.error(scriptName, `Error recreating segment: ${error.message}`);
        } else {
          alert(`${scriptName}: Error recreating segment: ${error.message}`);
        }
        return null;
      }
      };
      
      if (WazeToastr?.Alerts?.confirm) {
        WazeToastr.Alerts.confirm(
          scriptName,
          swapMsg,
          performRecreation,
          () => {
            log(`[${scriptName}] Segment recreation cancelled by user`);
          },
          'Continue',
          'Cancel'
        );
        return undefined;
      } else if (!window.confirm(swapMsg)) {
        log(`[${scriptName}] Segment recreation cancelled by user`);
        return null;
      }
      
      return await performRecreation();
    }
    return segmentId;
  }

  // Helper: Ensure WazeActionSetTurn is available (load if needed)
  function ensureWazeActionSetTurnLoaded() {
    if (typeof WazeActionSetTurn === 'function') {
      return true; // Already loaded
    }
    
    try {
      const SetTurnModule = require('Waze/Model/Graph/Actions/SetTurn');
      WazeActionSetTurn = SetTurnModule.default || SetTurnModule;
      log('[EZRoad] WazeActionSetTurn loaded successfully');
      return typeof WazeActionSetTurn === 'function';
    } catch (e) {
      log(`[EZRoad] Failed to load WazeActionSetTurn: ${e.message}`);
      return false;
    }
  }

  // Helper: A U-turn is only physically possible on a two-way segment.
  // Guards every legacy U-turn mutation path so a one-way segment can never
  // have its (nonsensical) U-turn record flipped to ALLOW.
  // Uses the SDK Segment.isTwoWay flag; falls back to isDrivable + direction
  // when the property is missing during early init. Returns false on error,
  // so the safe default is "not editable" rather than "assume two-way".
  // @param {number} segmentId - The segment ID
  // @return {boolean} true only when the segment is confirmed two-way
  async function isTwoWaySegmentForUturn(segmentId) {
    try {
      const seg = await wmeSDK.DataModel.Segments.getById({ segmentId });
      if (!seg) return false;
      if (typeof seg.isTwoWay === 'boolean') return seg.isTwoWay;
      const dir = typeof getDirectionFromSegment === 'function' ? getDirectionFromSegment(seg) : null;
      return dir === 'TWO_WAY';
    } catch (e) {
      log(`[EZRoad] isTwoWaySegmentForUturn: could not resolve segment ${segmentId}: ${e.message}`);
      return false;
    }
  }

  async function disallowOneWaySegmentUturns(segmentId) {
    if (!segmentId) return 0;
    if (await isTwoWaySegmentForUturn(segmentId)) return 0;

    const sdkSeg = await wmeSDK.DataModel.Segments.getById({ segmentId });
    if (!sdkSeg) {
      log(`[EZRoad] disallowOneWaySegmentUturns: segment ${segmentId} not found`);
      return 0;
    }

    if (typeof W === 'undefined' || !W.model || !W.model.getTurnGraph || !W.model.actionManager) {
      log('[EZRoad] disallowOneWaySegmentUturns: W model not available');
      return 0;
    }
    if (!ensureWazeActionSetTurnLoaded()) {
      log('[EZRoad] disallowOneWaySegmentUturns: WazeActionSetTurn not available');
      return 0;
    }

    let fixed = 0;
    const nodeIds = [sdkSeg.fromNodeId, sdkSeg.toNodeId].filter((nodeId) => nodeId != null);
    for (const nodeId of nodeIds) {
      try {
        if (!(await wmeSDK.DataModel.Turns.canEditTurnsThroughNode({ nodeId }))) continue;

        // Check this segment's own U-turn directly via isTurnAllowed instead of
        // getTurnsThroughNode, which throws if any *other* segment at the node
        // is outside the loaded viewport.
        const uturnAllowed = await wmeSDK.DataModel.Turns.isTurnAllowed({
          fromSegmentId: segmentId,
          nodeId,
          toSegmentId: segmentId,
        });
        if (!uturnAllowed) continue;

        const wNode = W.model.nodes.getObjectById(nodeId);
        const wSeg = W.model.segments.getObjectById(segmentId);
        if (!wNode || !wSeg) continue;

        const wTurn = W.model.getTurnGraph().getTurnThroughNode(wNode, wSeg, wSeg);
        if (!wTurn) continue;

        W.model.actionManager.add(
          new WazeActionSetTurn(
            W.model.getTurnGraph(),
            wTurn.withTurnData(wTurn.getTurnData().withState(0)) // 0 = DISALLOW
          )
        );
        fixed += 1;
        log(`[EZRoad] Cleaned up invalid allowed U-turn at node ${nodeId} on one-way segment ${segmentId}`);
      } catch (e) {
        log(`[EZRoad] disallowOneWaySegmentUturns: node ${nodeId} failed: ${e.message}`);
      }
    }

    return fixed;
  }

  let _uturnReconcileTimer = null;
  function scheduleUturnReconcile() {
    if (_uturnReconcileTimer) clearTimeout(_uturnReconcileTimer);
    _uturnReconcileTimer = setTimeout(async () => {
      _uturnReconcileTimer = null;
      try {
        const selection = await wmeSDK.Editing.getSelection();
        const candidates = new Set();
        if (selection && selection.objectType === 'segment' && selection.ids) {
          selection.ids.forEach((id) => candidates.add(id));
        }

        let totalFixed = 0;
        for (const segmentId of candidates) {
          try {
            totalFixed += await disallowOneWaySegmentUturns(segmentId);
          } catch (e) {
            log(`[EZRoad] reconcile(${segmentId}) failed: ${e.message}`);
          }
        }
        if (totalFixed > 0) {
          log(`[EZRoad] Reconcile: disallowed ${totalFixed} invalid U-turn(s) after edit`);
        }
      } catch (e) {
        log(`[EZRoad] scheduleUturnReconcile failed: ${e.message}`);
      }
    }, 250);
  }

  // Helper: Safely get U-turn records through a node, falling back to loaded
  // connectedSegmentIds if getTurnsThroughNode throws due to an unloaded neighbor
  // segment outside the current viewport.
  async function getNodeUturnsSafe(nodeId) {
    try {
      const turns = await wmeSDK.DataModel.Turns.getTurnsThroughNode({ nodeId });
      return turns.filter((turn) => turn.isUTurn);
    } catch (e) {
      log(`[EZRoad] getTurnsThroughNode(${nodeId}) failed (likely partial/edge node): ${e.message} — falling back to loaded connected segments`);
      const node = await wmeSDK.DataModel.Nodes.getById({ nodeId });
      if (!node || !Array.isArray(node.connectedSegmentIds)) return [];
      const fallbackTurns = [];
      for (const segId of node.connectedSegmentIds) {
        try {
          const seg = await wmeSDK.DataModel.Segments.getById({ segmentId: segId });
          if (!seg) continue;
          const isAllowed = await wmeSDK.DataModel.Turns.isTurnAllowed({
            fromSegmentId: segId,
            nodeId,
            toSegmentId: segId,
          });
          fallbackTurns.push({
            id: `${segId}_${nodeId}_${segId}`,
            fromSegmentId: segId,
            toSegmentId: segId,
            nodeId,
            isUTurn: true,
            isAllowed,
          });
        } catch (segErr) {
          // Skip unloaded/inaccessible segment
        }
      }
      return fallbackTurns;
    }
  }

  async function countNodeUturns(nodeId) {
    const turns = await getNodeUturnsSafe(nodeId);
    return {
      allowed: turns.filter((turn) => turn.isAllowed).length,
      disallowed: turns.filter((turn) => !turn.isAllowed).length,
    };
  }

  async function countAllUturns() {
    const counters = {
      nodes: 0,
      allowed: 0,
      disallowed: 0,
    };
    
    try {
      const nodes = await wmeSDK.DataModel.Nodes.getAll();
      
      for (const node of nodes) {
        if (!node || !node.connectedSegmentIds || node.connectedSegmentIds.length < 2) continue;

        try {
          const counter = await countNodeUturns(node.id);
          if (counter.allowed > 0 || counter.disallowed > 0) {
            counters.nodes++;
            counters.allowed += counter.allowed;
            counters.disallowed += counter.disallowed;
          }
        } catch (e) {
          log(`[EZRoad] Skipped node ${node.id} while counting U-turns: ${e.message}`);
        }
      }
    } catch (e) {
      log(`[EZRoad] Error counting U-turns: ${e.message}`);
    }
    
    return counters;
  }

  async function getSelectedNode() {
    try {
      const selection = await wmeSDK.Editing.getSelection();
      
      if (selection && selection.objectType === 'node' && selection.ids.length === 1) {
        const nodeId = selection.ids[0];
        return { id: nodeId };
      }
      
      return null;
    } catch (e) {
      return null;
    }
  }

  let uTurnPanelContainer = null;
  let createPanelRetry = null;
  
  function createUTurnPanel(retryCount = 0) {
    if (createPanelRetry) {
      clearTimeout(createPanelRetry);
      createPanelRetry = null;
    }
    
    removeUTurnPanel();
    
    try {
      let connectionsContainer = document.querySelector('.connections-edit');
      
      if (!connectionsContainer) {
        log(`[EZRoad] connections-edit container not found (attempt ${retryCount + 1}/5)`);
        
        if (retryCount < 5) {
          createPanelRetry = setTimeout(() => createUTurnPanel(retryCount + 1), 100);
          return;
        }
        
        log('[EZRoad] Failed to find connections-edit after 5 retries. Available DOM:', 
            document.querySelector('#edit-panel')?.className || 'edit-panel not found');
        return;
      }
      
      const container = document.createElement('div');
      container.id = 'ezroad-uturns-panel';
      container.className = 'ezroad-uturns-container';
      container.style.marginTop = '12px';
      container.style.paddingTop = '12px';
      container.style.borderTop = '1px solid var(--hairline, #dadce0)';
      
      const title = document.createElement('p');
      title.innerHTML = '<strong>U-Turns</strong>';
      title.style.margin = '0 0 8px 0';
      title.style.fontSize = '14px';
      container.appendChild(title);
      
      const counterText = document.createElement('p');
      counterText.id = 'ezroad-uturns-counter-text';
      counterText.style.fontSize = '12px';
      counterText.style.margin = '0 0 8px 0';
      counterText.style.color = 'inherit';
      container.appendChild(counterText);
      
      const allowBtn = document.createElement('wz-button');
      allowBtn.id = 'ezroad-uturns-allow-btn';
      allowBtn.color = 'shadowed';
      allowBtn.size = 'md';
      allowBtn.innerHTML = 'Allow All U-Turns';
      allowBtn.style.marginBottom = '4px';
      allowBtn.style.display = 'none';
      allowBtn.style.width = '100%';
      allowBtn.addEventListener('click', async () => {
        const node = await getSelectedNode();
        if (node) await switchNodeUturn(node.id, true);
      });
      container.appendChild(allowBtn);
      
      const disallowBtn = document.createElement('wz-button');
      disallowBtn.id = 'ezroad-uturns-disallow-btn';
      disallowBtn.color = 'shadowed';
      disallowBtn.size = 'md';
      disallowBtn.innerHTML = 'Disallow All U-Turns';
      disallowBtn.style.display = 'none';
      disallowBtn.style.width = '100%';
      disallowBtn.addEventListener('click', async () => {
        const node = await getSelectedNode();
        if (node) await switchNodeUturn(node.id, false);
      });
      container.appendChild(disallowBtn);
      
      connectionsContainer.appendChild(container);
      uTurnPanelContainer = container;
      log('[EZRoad] U-turn panel created successfully');
      updateUTurnPanel();
    } catch (e) {
      log(`[EZRoad] Error creating U-turn panel: ${e.message}`);
    }
  }

  function removeUTurnPanel() {
    if (createPanelRetry) {
      clearTimeout(createPanelRetry);
      createPanelRetry = null;
    }
    
    const panel = document.querySelector('#ezroad-uturns-panel');
    if (panel) {
      panel.remove();
      uTurnPanelContainer = null;
    }
  }

  async function updateUTurnPanel() {
    try {
      const node = await getSelectedNode();
      if (!node || !uTurnPanelContainer) return;
      
      const counter = await countNodeUturns(node.id);
      const counterText = document.getElementById('ezroad-uturns-counter-text');
      const allowBtn = document.getElementById('ezroad-uturns-allow-btn');
      const disallowBtn = document.getElementById('ezroad-uturns-disallow-btn');
      
      if (counterText) {
        counterText.innerHTML = `Allowed: ${counter.allowed}<br/>Disallowed: ${counter.disallowed}`;
      }
      
      if (allowBtn) allowBtn.style.display = counter.disallowed > 0 ? 'flex' : 'none';
      if (disallowBtn) disallowBtn.style.display = counter.allowed > 0 ? 'flex' : 'none';
    } catch (e) {
      log(`[EZRoad] Error updating U-turn panel: ${e.message}`);
    }
  }

  async function switchNodeUturn(nodeId, status) {
    if (!nodeId) {
      log('[EZRoad] switchNodeUturn: No nodeId provided');
      return { success: false, message: 'No node selected' };
    }
    
    if (!ensureWazeActionSetTurnLoaded()) {
      log('[EZRoad] switchNodeUturn: Could not load WazeActionSetTurn');
      return { success: false, message: 'WazeActionSetTurn not available. Please wait for WME to fully load and try again.' };
    }
    
    if (!(await wmeSDK.DataModel.Turns.canEditTurnsThroughNode({ nodeId }))) {
      log(`[EZRoad] switchNodeUturn: Cannot edit turns at node ${nodeId}`);
      return { success: false, message: 'Cannot edit turns at this node' };
    }
    
    let allTurns = await getNodeUturnsSafe(nodeId);
    allTurns = allTurns.filter((turn) => turn.isUTurn && turn.isAllowed !== status);

    const turnsBeforeTwoWayGuard = allTurns.length;
    const turns = [];
    for (const turn of allTurns) {
      if (await isTwoWaySegmentForUturn(turn.fromSegmentId)) {
        turns.push(turn);
      }
    }
    const skippedOneWayCount = turnsBeforeTwoWayGuard - turns.length;
    if (skippedOneWayCount > 0) {
      log(`[EZRoad] switchNodeUturn: skipped ${skippedOneWayCount} U-turn(s) on one-way segment(s) at node ${nodeId}`);
    }
    
    if (turns.length === 0) {
      if (skippedOneWayCount > 0) {
        log(`[EZRoad] Node ${nodeId}: no two-way U-turns to change (skipped ${skippedOneWayCount} one-way)`);
        return { success: false, message: `No two-way U-turns to change at this node (${skippedOneWayCount} one-way skipped)`, count: 0 };
      }
      log(`[EZRoad] Node ${nodeId}: all U-turns are already ${status ? 'ALLOWED' : 'DISALLOWED'}`);
      return { success: true, message: `All U-turns already ${status ? 'allowed' : 'disallowed'}`, count: 0 };
    }
    
    try {
      if (typeof W === 'undefined' || !W.model || !W.model.getTurnGraph || !W.model.actionManager) {
        log('[EZRoad] switchNodeUturn: W model not available');
        return { success: false, message: 'W model not available' };
      }
      
      const wNode = W.model.nodes.getObjectById(nodeId);
      if (!wNode) {
        log(`[EZRoad] switchNodeUturn: Could not get W model node ${nodeId}`);
        return { success: false, message: 'Could not retrieve node' };
      }
      
      let successCount = 0;
      for (let i = 0; i < turns.length; i++) {
        let turn = turns[i];
        const wSeg = W.model.segments.getObjectById(turn.fromSegmentId);
        if (wSeg) {
          const wTurn = W.model.getTurnGraph().getTurnThroughNode(wNode, wSeg, wSeg);
          if (wTurn) {
            W.model.actionManager.add(
              new WazeActionSetTurn(
                W.model.getTurnGraph(),
                wTurn.withTurnData(wTurn.getTurnData().withState(status ? 1 : 0))
              )
            );
            successCount++;
            log(`[EZRoad] Turn ${turn.id} switched to ${status ? 'ALLOW' : 'DISALLOW'}`);
          }
        }
      }
      
      await updateUTurnPanel();
      return { success: true, message: `${successCount} U-turns ${status ? 'allowed' : 'disallowed'}`, count: successCount };
    } catch (e) {
      log(`[EZRoad] Error switching node U-turns: ${e.message}`);
      await updateUTurnPanel();
      return { success: false, message: `Error: ${e.message}` };
    }
  }

  async function switchSegmentUturn(segmentId, direction = 'A') {
    if (!segmentId) {
      log('[EZRoad] switchSegmentUturn: No segmentId provided');
      return { success: false, message: 'No segment provided' };
    }
    
    if (!ensureWazeActionSetTurnLoaded()) {
      log('[EZRoad] switchSegmentUturn: Could not load WazeActionSetTurn');
      return { success: false, message: 'WazeActionSetTurn not available. Please wait for WME to fully load and try again.' };
    }
    
    const segment = await wmeSDK.DataModel.Segments.getById({ segmentId });
    if (!segment) {
      log(`[EZRoad] switchSegmentUturn: Segment ${segmentId} not found`);
      return { success: false, message: 'Segment not found' };
    }
    
    if (!(await isTwoWaySegmentForUturn(segmentId))) {
      log(`[EZRoad] switchSegmentUturn: Segment ${segmentId} is not two-way`);
      return { success: false, message: 'Segment is not two-way' };
    }
    
    const nodeId = direction === 'A' ? segment.fromNodeId : segment.toNodeId;
    if (!nodeId) {
      log(`[EZRoad] switchSegmentUturn: No node at direction ${direction}`);
      return { success: false, message: `No node at direction ${direction}` };
    }
    
    try {
      if (!(await wmeSDK.DataModel.Turns.canEditTurnsThroughNode({ nodeId }))) {
      log(`[EZRoad] switchSegmentUturn: Cannot edit turns at node ${nodeId}`);
      return { success: false, message: 'Cannot edit turns at this node' };
    }
    
      // Query this segment's own U-turn directly via isTurnAllowed — do NOT call
      // getTurnsThroughNode({ nodeId }), which throws if any *other* segment at the
      // node is outside the loaded viewport.
      const isCurrentlyAllowed = await wmeSDK.DataModel.Turns.isTurnAllowed({
        fromSegmentId: segmentId,
        nodeId: nodeId,
        toSegmentId: segmentId,
      });
      const newStatus = !isCurrentlyAllowed;

      if (typeof W === 'undefined' || !W.model || !W.model.getTurnGraph || !W.model.actionManager) {
        log('[EZRoad] switchSegmentUturn: W model not available');
        return { success: false, message: 'W model not available' };
      }
      
      const wSeg = W.model.segments.getObjectById(segmentId);
      const wNode = W.model.nodes.getObjectById(nodeId);
      
      if (!wSeg || !wNode) {
        log(`[EZRoad] switchSegmentUturn: Could not get W model objects`);
        return { success: false, message: 'Could not retrieve W model objects' };
      }
      
      const turn = W.model.getTurnGraph().getTurnThroughNode(wNode, wSeg, wSeg);
      if (!turn) {
        log(`[EZRoad] switchSegmentUturn: Could not get turn through node`);
        return { success: false, message: 'No U-turn found' };
      }
      
      W.model.actionManager.add(
        new WazeActionSetTurn(
          W.model.getTurnGraph(),
          turn.withTurnData(turn.getTurnData().withState(newStatus ? 1 : 0))
        )
      );
      
      log(`[EZRoad] U-turn at segment ${segmentId} direction ${direction} toggled to ${newStatus ? 'ALLOW' : 'DISALLOW'}`);
      await updateUTurnPanel();
      return { success: true, message: `U-turn toggled to ${newStatus ? 'allowed' : 'disallowed'}`, count: 1 };
    } catch (e) {
      log(`[EZRoad] Error toggling segment U-turn: ${e.message}`);
      await updateUTurnPanel();
      return { success: false, message: `Error: ${e.message}` };
    }
  }

  const handleUpdate = async (retryCount = 0) => {
    const selection = await wmeSDK.Editing.getSelection();

    if (!selection || selection.objectType !== 'segment' || !selection.ids || selection.ids.length === 0) return;

    if (!(await wmeSDK.Editing.isEditingAllowed())) {
      if (WazeToastr?.Alerts) {
        WazeToastr.Alerts.warning(`${scriptName}`, 'Editing is not currently allowed.', false, false, 3000);
      }
      return;
    }

    // Ensure segments are loaded before processing (bounded retries)
    try {
      for (const id of selection.ids) {
        const seg = await wmeSDK.DataModel.Segments.getById({ segmentId: id });
        if (!seg) {
          if (retryCount < 5) {
            log(`Segment ${id} not fully loaded, waiting... (retry ${retryCount + 1}/5)`);
            setTimeout(() => handleUpdate(retryCount + 1), 200);
          } else {
            log(`Segment ${id} still unavailable after 5 retries, aborting update.`);
          }
          return;
        }
      }
    } catch (e) {
      log(`[${scriptName}] Error validating segments: ${e}`);
      return;
    }

    log(`[${scriptName}] Updating RoadType`);
    const options = getOptions();
    let alertMessageParts = [];
    let updatedRoadType = false;
    let updatedLockLevel = false;
    let updatedSpeedLimit = false;
    let updatedPaved = false;
    let updatedSurface = false;
    let updatedCityName = false;
    let updatedSegmentName = false;
    let updatedUTurn = false;
    const targetSurfaceType =
      isBeta && options.rememberLastSurfaceType && isValidSurfaceType(options.lastSurfaceType)
        ? options.lastSurfaceType
        : null;
    const shouldApplySurface = targetSurfaceType !== null;
    let hasSurfaceEligibleSegment = false;

    // If copySegmentAttributes is checked, copy all attributes from a connected segment
    if (options.copySegmentAttributes && !window.suppressCopySegmentAttributes) {
      for (const id of selection.ids) {
        await runPhase(async () => {
            try {
            const seg = await wmeSDK.DataModel.Segments.getById({ segmentId: id });
            if (!seg) return;
              const fromNode = seg.fromNodeId;
              const toNode = seg.toNodeId;
            const connectedSegIds = await getConnectedSegmentIDs(id);
            const loadedConnected = await Promise.all(
              connectedSegIds.map((sid) => wmeSDK.DataModel.Segments.getById({ segmentId: sid }))
            );
            const fromNodeSegs = loadedConnected.filter(
              (s) =>
                s &&
                (s.fromNodeId === fromNode || s.fromNodeId === toNode || s.toNodeId === fromNode || s.toNodeId === toNode) &&
                s.id !== id
            );

            let preferredSeg = null;
            for (const s of fromNodeSegs) {
              if (!s || !s.primaryStreetId) continue;
              const street = await wmeSDK.DataModel.Streets.getById({ streetId: s.primaryStreetId });
              if (street && street.name) {
                preferredSeg = s;
                break;
              }
            }

              let segsToTry = [];
              if (preferredSeg) {
                segsToTry.push(preferredSeg.id);
                segsToTry = segsToTry.concat(connectedSegIds.filter((cid) => cid !== preferredSeg.id));
              } else {
                segsToTry = connectedSegIds;
              }

              let found = false;
            for (const connectedSegId of segsToTry) {
              const connectedSeg = await wmeSDK.DataModel.Segments.getById({ segmentId: connectedSegId });
              if (!connectedSeg || !connectedSeg.primaryStreetId) continue;
              const street = await wmeSDK.DataModel.Streets.getById({ streetId: connectedSeg.primaryStreetId });
                if (street && street.name) {
                  try {
                  await wmeSDK.DataModel.Segments.updateSegment({
                      segmentId: id,
                      fwdSpeedLimit: connectedSeg.fwdSpeedLimit,
                      revSpeedLimit: connectedSeg.revSpeedLimit,
                      roadType: connectedSeg.roadType,
                      lockRank: connectedSeg.lockRank,
                      elevationLevel: connectedSeg.elevationLevel,
                      direction: getDirectionFromSegment(connectedSeg),
                      flagAttributes: { unpaved: connectedSeg.flagAttributes?.unpaved === true },
                    });
                  } catch (updateError) {
                    log(`[${scriptName}] updateSegment error (will retry with individual properties): ` + updateError);
                    const propsToTry = [
                      { name: 'fwdSpeedLimit', value: connectedSeg.fwdSpeedLimit },
                      { name: 'revSpeedLimit', value: connectedSeg.revSpeedLimit },
                      { name: 'roadType', value: connectedSeg.roadType },
                      { name: 'lockRank', value: connectedSeg.lockRank },
                      { name: 'elevationLevel', value: connectedSeg.elevationLevel },
                      { name: 'direction', value: getDirectionFromSegment(connectedSeg) },
                    ];
                  for (const prop of propsToTry) {
                      try {
                        if (prop.value !== undefined && prop.value !== null) {
                          const updateObj = { segmentId: id };
                          updateObj[prop.name] = prop.value;
                        await wmeSDK.DataModel.Segments.updateSegment(updateObj);
                        }
                      } catch (e) {
                        log(`[${scriptName}] Failed to update ${prop.name}: ` + e);
                      }
                    }
                  }
                  try {
                  await wmeSDK.DataModel.Segments.updateAddress({
                      segmentId: id,
                      addressData: {
                      primaryStreetId: connectedSeg.primaryStreetId,
                      alternateStreetIds: connectedSeg.alternateStreetIds || [],
                      },
                    });
                  } catch (addrError) {
                    log(`[${scriptName}] updateAddress error: ` + addrError);
                  }
                  alertMessageParts.push(`[${scriptName}] Copied all attributes from connected segment.`);
                  found = true;
                  break;
                }
              }

              if (!found) {
                let fallbackSegId = null;
              const segObj = await wmeSDK.DataModel.Segments.getById({ segmentId: id });
              if (segObj) {
                const fNode = segObj.fromNodeId;
                const tNode = segObj.toNodeId;
                const allSegs = await wmeSDK.DataModel.Segments.getAll();
                for (const s of allSegs) {
                  if (s.id !== id && (s.fromNodeId === fNode || s.toNodeId === fNode || s.fromNodeId === tNode || s.toNodeId === tNode)) {
                    fallbackSegId = s.id;
                    break;
                  }
                  }
                }
                if (fallbackSegId) {
                const connectedSeg = await wmeSDK.DataModel.Segments.getById({ segmentId: fallbackSegId });
                if (connectedSeg) {
                  try {
                    await wmeSDK.DataModel.Segments.updateSegment({
                      segmentId: id,
                      fwdSpeedLimit: connectedSeg.fwdSpeedLimit,
                      revSpeedLimit: connectedSeg.revSpeedLimit,
                      roadType: connectedSeg.roadType,
                      lockRank: connectedSeg.lockRank,
                      elevationLevel: connectedSeg.elevationLevel,
                      direction: getDirectionFromSegment(connectedSeg),
                      flagAttributes: { unpaved: connectedSeg.flagAttributes?.unpaved === true },
                    });
                  } catch (updateError) {
                    log(`[${scriptName}] updateSegment error in fallback (will retry with individual properties): ` + updateError);
                    const propsToTry = [
                      { name: 'fwdSpeedLimit', value: connectedSeg.fwdSpeedLimit },
                      { name: 'revSpeedLimit', value: connectedSeg.revSpeedLimit },
                      { name: 'roadType', value: connectedSeg.roadType },
                      { name: 'lockRank', value: connectedSeg.lockRank },
                      { name: 'elevationLevel', value: connectedSeg.elevationLevel },
                      { name: 'direction', value: getDirectionFromSegment(connectedSeg) },
                    ];
                    for (const prop of propsToTry) {
                      try {
                        if (prop.value !== undefined && prop.value !== null) {
                          const updateObj = { segmentId: id };
                          updateObj[prop.name] = prop.value;
                          await wmeSDK.DataModel.Segments.updateSegment(updateObj);
                        }
                      } catch (e) {
                        log(`[${scriptName}] Failed to update ${prop.name}: ` + e);
                      }
                    }
                  }
                  try {
                    await wmeSDK.DataModel.Segments.updateAddress({
                      segmentId: id,
                      addressData: {
                      primaryStreetId: connectedSeg.primaryStreetId,
                      alternateStreetIds: connectedSeg.alternateStreetIds || [],
                      },
                    });
                  } catch (addrError) {
                    log(`[${scriptName}] updateAddress error in fallback: ` + addrError);
                  }
                  alertMessageParts.push(`[${scriptName}] Copied all attributes from connected segment.`);
                  log(`[${scriptName}] Copied all attributes from connected segment (fallback, no valid street name).`);
                }
                } else {
                  alertMessageParts.push(`[${scriptName}] No connected segment found to copy attributes.`);
                }
              }
            } catch (error) {
              console.error(`[${scriptName}] Error copying all attributes:`, error);
            }
      });
      }
        if (alertMessageParts.length) {
          if (WazeToastr?.Alerts) {
            WazeToastr.Alerts.info(`${scriptName}`, alertMessageParts.join('<br>'), false, false, 5000);
          } else {
            alert(`${scriptName} ` + alertMessageParts.join('\n'));
          }
        }
      await safeAutosave('Quick Update (Copy Attributes)');
      return;
    }

    // Apply motorbike restriction across ALL selected segments (awaited before individual updates; autosave handled at end)
    if (options.restrictExceptMotorbike) {
      log(`[${scriptName}] Applying motorbike restriction to all selected segments via WME SDK...`);
      await applyMotorbikeOnlyRestrictionToSegments(selection.ids, { skipAutosave: true });
    }

    let waitingForConfirmation = false;
    const processedSegmentIds = [];

    for (const origId of selection.ids) {
      let id = origId;
      let copyConnectedNameData = null;
      if (options.roadType) {
        const seg = await wmeSDK.DataModel.Segments.getById({ segmentId: id });
        if (!seg) continue;
        const currentIsPed = isNonDrivableType(seg.roadType);
        const targetIsPed = isNonDrivableType(options.roadType);
        if (!currentIsPed && targetIsPed && options.copySegmentName) {
          const fromNode = seg.fromNodeId;
          const toNode = seg.toNodeId;
          let connectedSegId = null;
          const allSegs = await wmeSDK.DataModel.Segments.getAll();
          for (const s of allSegs) {
            if (s.id !== id && (s.fromNodeId === fromNode || s.toNodeId === fromNode || s.fromNodeId === toNode || s.toNodeId === toNode)) {
              connectedSegId = s.id;
              break;
            }
          }
          if (connectedSegId) {
            const connectedSeg = await wmeSDK.DataModel.Segments.getById({ segmentId: connectedSegId });
            if (connectedSeg) {
            copyConnectedNameData = {
              primaryStreetId: connectedSeg.primaryStreetId,
              alternateStreetIds: connectedSeg.alternateStreetIds || [],
            };
          }
        }
        }
        const newId = await recreateSegmentIfNeeded(id, options.roadType, copyConnectedNameData);
        if (newId === undefined) {
          waitingForConfirmation = true;
          break;
        }
        if (!newId) continue;
        if (newId !== id) {
          id = newId;
        }
      }

      processedSegmentIds.push(id);

      // Consolidated: Road Type + Lock + Speed + Unpaved (single atomic SDK call)
      await runPhase(async () => {
        const seg = await wmeSDK.DataModel.Segments.getById({ segmentId: id });
        if (!seg) return;
          const updateObj = { segmentId: id };
          let hasUpdates = false;

          // --- Road Type ---
          if (options.roadType) {
            const selectedRoad = roadTypes.find((rt) => rt.value === options.roadType);
          log(`[${scriptName}] Segment ID: ${id}, Current Road Type: ${seg.roadType}, Target Road Type: ${options.roadType}, Target Road Name : ${selectedRoad?.name}`);
            if (seg.roadType === options.roadType) {
              log(`[${scriptName}] Segment ID: ${id} already has the target road type: ${options.roadType}. Skipping update.`);
              alertMessageParts.push(`Road Type: <b>${roadTypeName(selectedRoad)} exists. Skipping update.</b>`);
              updatedRoadType = true;
            } else {
              updateObj.roadType = options.roadType;
              hasUpdates = true;
                alertMessageParts.push(`Road Type: <b>${roadTypeName(selectedRoad)}</b>`);
                updatedRoadType = true;
              }
            }

          // --- Lock Level ---
          if (options.setLock) {
          const userInfo = await wmeSDK.State.getUserInfo();
          const rank = userInfo ? userInfo.rank : 0;
            const selectedRoad = roadTypes.find((rt) => rt.value === options.roadType);
            if (selectedRoad) {
              let lockSetting = options.locks.find((l) => l.id === selectedRoad.id);
              if (lockSetting) {
                let toLock = lockSetting.lock;
                if (toLock === 'HRCS') {
                toLock = await getHighestSegLock(id);
                } else {
                  toLock = parseInt(toLock, 10);
                toLock = Math.max(toLock - 1, 0);
                }
                if (rank < toLock) toLock = rank;

                log(`[${scriptName}] Lock level to set: ${toLock}`);
              const displayLockLevel = isNaN(toLock) ? 'HRCS' : `L${toLock + 1}`;
              const currentRankNum = seg.lockRank ?? 0;
              const currentDisplayLockLevel = `L${currentRankNum + 1}`;
              if (seg.lockRank === toLock || (lockSetting.lock === 'HRCS' && currentDisplayLockLevel === displayLockLevel && seg.lockRank !== null)) {
                    log(`[${scriptName}] Segment ID: ${id} already has the target lock level: ${displayLockLevel}. Skipping update.`);
                    alertMessageParts.push(`Lock Level: <b>${displayLockLevel} exists. Skipping update.</b>`);
                    updatedLockLevel = true;
                  } else {
                  updateObj.lockRank = toLock;
                  hasUpdates = true;
                    alertMessageParts.push(`Lock Level: <b>${displayLockLevel}</b>`);
                    updatedLockLevel = true;
                  }
                }
              }
            }

          // --- Speed Limit ---
          if (options.updateSpeed) {
          const targetRt = options.roadType || seg.roadType;
          if (isNonDrivableType(targetRt)) {
            log(`Skipping speed limit update for Non-Drivable type segment (roadType: ${targetRt})`);
              alertMessageParts.push(`Speed Limit: <b>Skipped (Non-Drivable type)</b>`);
              updatedSpeedLimit = true;
            } else {
            const selectedRoad = roadTypes.find((rt) => rt.value === options.roadType);
            if (selectedRoad) {
              const speedSetting = options.speeds.find((s) => s.id === selectedRoad.id);
              if (speedSetting) {
                const speedValue = parseInt(speedSetting.speed, 10);
                const speedToSet = !isNaN(speedValue) && speedValue > 0 ? speedValue : null;
                const needsUpdate = seg.fwdSpeedLimit != speedToSet || seg.revSpeedLimit != speedToSet;
                log(`Current fwd speed: ${seg.fwdSpeedLimit}, rev speed: ${seg.revSpeedLimit}, target speed: ${speedToSet}, needs update: ${needsUpdate}`);
                if (needsUpdate) {
                    updateObj.fwdSpeedLimit = speedToSet;
                    updateObj.revSpeedLimit = speedToSet;
                    hasUpdates = true;
                  alertMessageParts.push(`Speed Limit: <b>${speedToSet !== null ? speedToSet : 'unset'}</b>`);
                  updatedSpeedLimit = true;
                } else {
                  log(`Segment ID: ${id} already has the target speed limit: ${speedToSet}. Skipping update.`);
                  alertMessageParts.push(`Speed Limit: <b>${speedToSet !== null ? speedToSet : 'unset'} exists. Skipping update.</b>`);
                  updatedSpeedLimit = true;
                  }
                }
              }
            }
          } else {
            log('Speed updates disabled');
          }

          // --- Unpaved/Paved ---
          try {
            const effectiveRoadType = options.roadType || seg.roadType;
          if (shouldApplySurface && isSurfaceTypeSupported(effectiveRoadType)) {
            hasSurfaceEligibleSegment = true;
            log(`Deferring surface update to remembered beta surface type: ${SURFACE_TYPES[targetSurfaceType]} (${targetSurfaceType})`);
          } else {
            const isPedestrian = isNonDrivableType(effectiveRoadType);
            let unpavedValue = false;
            let statusMessage = '';
            if (isPedestrian) {
              unpavedValue = false;
              statusMessage = 'Paved (pedestrian type)';
            } else if (options.unpaved) {
              unpavedValue = true;
              statusMessage = 'Unpaved';
            } else {
              unpavedValue = false;
              statusMessage = 'Paved';
            }
            const currentUnpaved = seg.flagAttributes?.unpaved === true;
            if (!isPedestrian && currentUnpaved !== unpavedValue) {
              updateObj.flagAttributes = { unpaved: unpavedValue };
              hasUpdates = true;
              log(`Updated unpaved status via SDK: ${statusMessage} (unpaved=${unpavedValue})`);
            } else if (!isPedestrian && currentUnpaved === unpavedValue) {
              log(`Unpaved status already matches: ${statusMessage} — skipping SDK call`);
            }
            alertMessageParts.push(`Paved Status: <b>${statusMessage}</b>`);
            updatedPaved = true;
          }
          } catch (e) {
            log('Error updating unpaved status via SDK: ' + e);
          if (WazeToastr?.Alerts) {
            WazeToastr.Alerts.error(scriptName, `Error updating paved status: ${e.message}`, false, false, 5000);
          }
          }

          // --- Execute single atomic update ---
          if (hasUpdates) {
            try {
            await wmeSDK.DataModel.Segments.updateSegment(updateObj);
            } catch (error) {
              console.error(`[${scriptName}] Error updating segment:`, error);
            }
          }
      });

      // Handling the street & city
      await runPhase(async () => {
        try {
        let city = null;
        let street = null;
          const segment = await wmeSDK.DataModel.Segments.getById({ segmentId: id });
          if (!segment) return;

        if (options.setStreetCity) {
            city = await getOrCreateEmptyCity();
        } else {
          city = null;
          try {
              city = await getTopCity();
            if (city && city.name === undefined) {
              log('Top city not fully loaded, will check connected segments');
              city = null;
            }
          } catch (e) {
            log(`Error getting top city: ${e}`);
            city = null;
          }
          log(`Top city: ${city ? `name="${city.name}", isEmpty=${city.isEmpty}, id=${city.id}` : 'null'}`);

          if (!city || city.isEmpty) {
            log('Top city not found or empty, checking connected segments...');
            try {
                const connectedAddress = await getFirstConnectedSegmentAddress(id);
            if (connectedAddress && connectedAddress.city && connectedAddress.city.id) {
                  const connectedCity = await wmeSDK.DataModel.Cities.getById({ cityId: connectedAddress.city.id });
              log(`Connected segment city: ${connectedCity ? `name="${connectedCity.name}", isEmpty=${connectedCity.isEmpty}, id=${connectedCity.id}` : 'null'}`);
                if (connectedCity && !connectedCity.isEmpty && connectedCity.name !== undefined) {
                city = connectedCity;
              }
            } else {
              log('No connected address found');
              }
            } catch (e) {
              log(`Error getting connected segment city: ${e}`);
            }
          }

          if (!city || city.isEmpty) {
            log('No valid city found, using empty city');
              city = await getOrCreateEmptyCity();
          }
        }

        if (options.setStreet) {
            street = await wmeSDK.DataModel.Streets.getStreet({
            cityId: city.id,
            streetName: '',
          });
          if (!street) {
              street = await wmeSDK.DataModel.Streets.addStreet({
              streetName: '',
              cityId: city.id,
            });
          }
            await wmeSDK.DataModel.Segments.updateAddress({
            segmentId: id,
            addressData: {
            primaryStreetId: street.id,
            alternateStreetIds: [],
            },
          });
        } else if (options.setStreetCity) {
          const currentStreet =
            segment && segment.primaryStreetId
                ? await wmeSDK.DataModel.Streets.getById({
                  streetId: segment.primaryStreetId,
                })
              : null;
          const streetName = currentStreet ? currentStreet.name || '' : '';
            street = await wmeSDK.DataModel.Streets.getStreet({
            cityId: city.id,
            streetName: streetName,
          });
          if (!street) {
              street = await wmeSDK.DataModel.Streets.addStreet({
              streetName: streetName,
              cityId: city.id,
            });
          }
          let newAltStreetIds = [];
          if (segment && segment.alternateStreetIds) {
              for (const altStreetId of segment.alternateStreetIds) {
                const altStreet = await wmeSDK.DataModel.Streets.getById({ streetId: altStreetId });
              if (altStreet && altStreet.name !== undefined) {
                  let altInCity = await wmeSDK.DataModel.Streets.getStreet({
                  cityId: city.id,
                  streetName: altStreet.name || '',
                });
                if (!altInCity) {
                    altInCity = await wmeSDK.DataModel.Streets.addStreet({
                    streetName: altStreet.name || '',
                    cityId: city.id,
                  });
                }
                newAltStreetIds.push(altInCity.id);
              }
          }
            }
            await wmeSDK.DataModel.Segments.updateAddress({
            segmentId: id,
            addressData: {
            primaryStreetId: street.id,
            alternateStreetIds: newAltStreetIds,
            },
          });
            await pushCityNameAlert(city.id, alertMessageParts);
          updatedCityName = true;
        } else {
          if (segment && (segment.primaryStreetId || (segment.alternateStreetIds && segment.alternateStreetIds.length))) {
              let currentStreet = segment.primaryStreetId ? await wmeSDK.DataModel.Streets.getById({ streetId: segment.primaryStreetId }) : null;
            let streetName = currentStreet ? currentStreet.name || '' : '';
            log(`Before getStreet/addStreet: cityId=${city.id}, streetName="${streetName}"`);
              street = await wmeSDK.DataModel.Streets.getStreet({ cityId: city.id, streetName });
            if (!street) {
              log(`Street not found, creating new street with cityId=${city.id}, streetName="${streetName}"`);
                street = await wmeSDK.DataModel.Streets.addStreet({ streetName, cityId: city.id });
            }
            log(`After getStreet/addStreet: street.id=${street?.id}, street.cityId=${street?.cityId}`);
            let newAltStreetIds = [];
            if (segment && segment.alternateStreetIds && city) {
                for (const altStreetId of segment.alternateStreetIds) {
                  const altStreet = await wmeSDK.DataModel.Streets.getById({ streetId: altStreetId });
                if (altStreet && altStreet.name !== undefined) {
                    let altInCity = await wmeSDK.DataModel.Streets.getStreet({
                    cityId: city.id,
                    streetName: altStreet.name || '',
                  });
                  if (!altInCity) {
                      altInCity = await wmeSDK.DataModel.Streets.addStreet({
                      streetName: altStreet.name || '',
                      cityId: city.id,
                    });
                  }
                  newAltStreetIds.push(altInCity.id);
                }
                }
            }
            log(`About to updateAddress: cityId=${city.id}, street.id=${street.id}, altStreetIds=${newAltStreetIds.join(',')}`);
              await wmeSDK.DataModel.Segments.updateAddress({
              segmentId: id,
              addressData: {
              primaryStreetId: street.id,
              alternateStreetIds: newAltStreetIds.length > 0 ? newAltStreetIds : undefined,
              },
            });
          } else {
            log(`Segment has no primary street, using determined city: ${city ? `id=${city.id}, name="${city.name}"` : 'null'}`);
              street = await wmeSDK.DataModel.Streets.getStreet({ cityId: city.id, streetName: '' });
            if (!street) {
                street = await wmeSDK.DataModel.Streets.addStreet({ streetName: '', cityId: city.id });
            }
              await wmeSDK.DataModel.Segments.updateAddress({
              segmentId: id,
              addressData: {
              primaryStreetId: street.id,
              alternateStreetIds: undefined,
              },
            });
          }
        }
        log(`City Name: ${city?.name}, City ID: ${city?.id}, Street ID: ${street?.id}`);
        } catch (addrErr) {
          log(`Error updating street/city for segment ${id}: ${addrErr}`);
      }
      });

      // 3a. Copy segment name from connected segment if enabled
      await runPhase(async () => {
          if (options.copySegmentName) {
            try {
            const seg = await wmeSDK.DataModel.Segments.getById({ segmentId: id });
            if (!seg) return;
            // Gather connected segments on both ends (reverseDirection=true first, then false;
            // handles both physical nodes and virtual nodes used by pedestrian segments).
            const [aSideSegs, bSideSegs] = await Promise.all([
              wmeSDK.DataModel.Segments.getConnectedSegments({ segmentId: id, reverseDirection: true }),
              wmeSDK.DataModel.Segments.getConnectedSegments({ segmentId: id, reverseDirection: false }),
            ]);

              let segsToTry = [];
              if (aSideSegs.length > 0) {
                segsToTry = aSideSegs.map((s) => s.id);
              }
              if (bSideSegs.length > 0) {
                segsToTry = segsToTry.concat(bSideSegs.map((s) => s.id));
              }
              
              const selectedSegStreetId = seg.primaryStreetId;
              const selectedSegAltStreetIds = seg.alternateStreetIds || [];
              let selectedSegStreetName = '';
              let selectedSegAltNames = [];
              
              if (selectedSegStreetId) {
                try {
                const selectedStreet = await wmeSDK.DataModel.Streets.getById({ streetId: selectedSegStreetId });
                  if (selectedStreet && selectedStreet.name) {
                    selectedSegStreetName = selectedStreet.name;
                  }
                } catch (e) {
                  log(`Error getting selected segment's primary street: ${e}`);
                }
              }
              
            for (const altId of selectedSegAltStreetIds) {
                try {
                const altStreet = await wmeSDK.DataModel.Streets.getById({ streetId: altId });
                  if (altStreet && altStreet.name) {
                    selectedSegAltNames.push(altStreet.name);
                  }
                } catch (e) {
                  log(`Error getting selected segment's alternate street: ${e}`);
                }
            }
              
              let found = false;
              log(`[copySegmentName] Starting with ${segsToTry.length} connected segments. Selected primary="${selectedSegStreetName}"`);
              
              let tier1Matches = [];
            for (const connectedSegId of segsToTry) {
              const connectedSeg = await wmeSDK.DataModel.Segments.getById({ segmentId: connectedSegId });
                if (!connectedSeg) continue;
                
                const connectedStreetId = connectedSeg.primaryStreetId;
                let connectedStreetName = '';
                
                try {
                const connectedStreet = connectedStreetId
                  ? await wmeSDK.DataModel.Streets.getById({ streetId: connectedStreetId })
                  : null;
                  if (connectedStreet && connectedStreet.name === undefined && connectedStreet.cityId === undefined) {
                    log(`[copySegmentName] Segment ${connectedSegId}: Street not fully loaded, skipping`);
                    continue;
                  }
                  if (connectedStreet && connectedStreet.name) {
                    connectedStreetName = connectedStreet.name;
                  }
                } catch (e) {
                  log(`[copySegmentName] Segment ${connectedSegId}: Error getting street: ${e}`);
                  continue;
                }
                
                if (selectedSegStreetName !== '' && selectedSegStreetName === connectedStreetName) {
                  const altCount = (connectedSeg.alternateStreetIds || []).length;
                  log(`[copySegmentName] Found TIER 1 match at segment ${connectedSegId}: "${connectedStreetName}" (with ${altCount} alt IDs)`);
                  tier1Matches.push({ segId: connectedSegId, seg: connectedSeg, altCount });
                }
              }
              
              let tier1Match = null;
              if (tier1Matches.length > 0) {
                tier1Matches.sort((a, b) => b.altCount - a.altCount);
                tier1Match = tier1Matches[0];
                log(`[copySegmentName] Selected TIER 1 match: segment ${tier1Match.segId} with ${tier1Match.altCount} alts`);
              }
              
              if (tier1Match) {
                const connectedSeg = tier1Match.seg;
                const connectedAltStreetIds = connectedSeg.alternateStreetIds || [];
                let connectedAltNames = [];
                
                log(`[copySegmentName] Connected segment has ${connectedAltStreetIds.length} alt IDs: ${connectedAltStreetIds.join(', ')}`);
              for (const altId of connectedAltStreetIds) {
                  try {
                  const altStreet = await wmeSDK.DataModel.Streets.getById({ streetId: altId });
                    if (altStreet && altStreet.name) {
                      connectedAltNames.push({ name: altStreet.name, id: altId });
                      log(`[copySegmentName] Alt ID ${altId}: "${altStreet.name}"`);
                    } else {
                      log(`[copySegmentName] Alt ID ${altId}: Street not found or has no name`);
                    }
                  } catch (e) {
                    log(`[copySegmentName] Error loading alt ID ${altId}: ${e}`);
                  }
              }
                log(`[copySegmentName] Total alt names found: ${connectedAltNames.length}`);
                log(`[copySegmentName] Selected segment currently has ${selectedSegAltStreetIds.length} alt IDs: ${selectedSegAltStreetIds.join(', ')}`);
                log(`[copySegmentName] Selected segment alt names: ${selectedSegAltNames.join(', ')}`);
                
                log(`TIER 1: Primary names match ("${selectedSegStreetName}"). Merging alts.`);
              const newAltIds = [...selectedSegAltStreetIds];
                const addedAltNames = [];
                
                connectedAltStreetIds.forEach((connAltId) => {
                const isAlreadyPresent =
                  selectedSegAltStreetIds.includes(connAltId) ||
                  selectedSegAltNames.some((altName) => {
                    const foundAlt = connectedAltNames.find((ca) => ca.id === connAltId);
                    return foundAlt && foundAlt.name === altName;
                                         });
                  
                  if (!isAlreadyPresent) {
                    newAltIds.push(connAltId);
                  const altName = connectedAltNames.find((ca) => ca.id === connAltId);
                    if (altName) addedAltNames.push(altName.name);
                    log(`[copySegmentName] Adding missing alt: ID ${connAltId} = "${altName ? altName.name : 'NOT FOUND'}"`);
                  } else {
                    log(`[copySegmentName] Alt ID ${connAltId} already present, skipping`);
                  }
                });
                log(`[copySegmentName] Final newAltIds: ${newAltIds.join(', ')}, addedAltNames: ${addedAltNames.join(', ')}`);
                
                let newPrimaryStreetId = selectedSegStreetId;
                let newAltStreetIds = newAltIds;
              const copyMsg =
                addedAltNames.length > 0
                  ? `Merged: <b>${selectedSegStreetName}</b> (Added alts: ${addedAltNames.join(', ')})`
                  : `Already has: <b>${selectedSegStreetName}</b> (No new alts to add)`;
                
                if (options.setStreetCity) {
                const emptyCity = await getOrCreateEmptyCity();
                let primaryStreetInEmptyCity = await wmeSDK.DataModel.Streets.getStreet({
                      cityId: emptyCity.id,
                    streetName: selectedSegStreetName || '',
                    });
                  if (!primaryStreetInEmptyCity) {
                  primaryStreetInEmptyCity = await wmeSDK.DataModel.Streets.addStreet({
                      streetName: selectedSegStreetName || '',
                        cityId: emptyCity.id,
                      });
                    }
                  newPrimaryStreetId = primaryStreetInEmptyCity.id;
                  
                  let newAltStreetIdsInEmptyCity = [];
                for (const altId of newAltStreetIds) {
                  const altStreet = await wmeSDK.DataModel.Streets.getById({ streetId: altId });
                      if (altStreet && altStreet.name) {
                    let altInEmptyCity = await wmeSDK.DataModel.Streets.getStreet({
                          cityId: emptyCity.id,
                        streetName: altStreet.name,
                        });
                        if (!altInEmptyCity) {
                      altInEmptyCity = await wmeSDK.DataModel.Streets.addStreet({
                          streetName: altStreet.name,
                            cityId: emptyCity.id,
                          });
                        }
                      newAltStreetIdsInEmptyCity.push(altInEmptyCity.id);
                      }
                }
                  
                  log(`[copySegmentName] Calling updateAddress (setStreetCity=true) with primaryStreetId=${newPrimaryStreetId}, alternateStreetIds=[${newAltStreetIdsInEmptyCity.join(', ')}]`);
                await wmeSDK.DataModel.Segments.updateAddress({
                      segmentId: id,
                    addressData: {
                    primaryStreetId: newPrimaryStreetId,
                    alternateStreetIds: newAltStreetIdsInEmptyCity,
                    },
                  });
                await pushCityNameAlert(emptyCity.id, alertMessageParts);
                  updatedCityName = true;
                } else {
                  log(`[copySegmentName] Calling updateAddress with primaryStreetId=${newPrimaryStreetId}, alternateStreetIds=[${newAltStreetIds.join(', ')}]`);
                await wmeSDK.DataModel.Segments.updateAddress({
                    segmentId: id,
                    addressData: {
                    primaryStreetId: newPrimaryStreetId,
                      alternateStreetIds: newAltStreetIds,
                    },
                    });
                  if (connectedSeg.primaryStreetId) {
                  const connectedPrimaryStreet = await wmeSDK.DataModel.Streets.getById({ streetId: connectedSeg.primaryStreetId });
                    if (connectedPrimaryStreet) {
                    await pushCityNameAlert(connectedPrimaryStreet.cityId, alertMessageParts);
                      updatedCityName = true;
                    }
                  }
                }
                
              alertMessageParts.push(`Copied Name: ${copyMsg}`);
                    updatedSegmentName = true;
                found = true;
              } else {
                let tier3Candidates = [];
                let tier2Candidates = [];
                
              for (const connectedSegId of segsToTry) {
                const connectedSeg = await wmeSDK.DataModel.Segments.getById({ segmentId: connectedSegId });
                  if (!connectedSeg) continue;
                  
                  const connectedStreetId = connectedSeg.primaryStreetId;
                  const connectedAltStreetIds = connectedSeg.alternateStreetIds || [];
                  let connectedStreetName = '';
                  
                  try {
                  const connectedStreet = connectedStreetId
                    ? await wmeSDK.DataModel.Streets.getById({ streetId: connectedStreetId })
                    : null;
                    if (connectedStreet && connectedStreet.name === undefined && connectedStreet.cityId === undefined) {
                      log(`[copySegmentName] Segment ${connectedSegId}: Street not fully loaded, skipping`);
                      continue;
                    }
                    if (connectedStreet && connectedStreet.name) {
                      connectedStreetName = connectedStreet.name;
                    }
                  } catch (e) {
                    log(`[copySegmentName] Segment ${connectedSegId}: Error getting street: ${e}`);
                    continue;
                  }
                  
                  if (!connectedStreetName && connectedAltStreetIds.length === 0) {
                    log(`[copySegmentName] Segment ${connectedSegId}: No primary name and no alt IDs, skipping`);
                    continue;
                  }
                  
                  const altCount = connectedAltStreetIds.length;
                  
                  if (selectedSegStreetName === '' && selectedSegAltNames.length === 0) {
                    tier3Candidates.push({ segId: connectedSegId, seg: connectedSeg, altCount, streetName: connectedStreetName });
                    log(`[copySegmentName] TIER 3 candidate: segment ${connectedSegId} with ${altCount} alts`);
                  } else {
                    tier2Candidates.push({ segId: connectedSegId, seg: connectedSeg, altCount, streetName: connectedStreetName });
                    log(`[copySegmentName] TIER 2 candidate: segment ${connectedSegId} with ${altCount} alts`);
                  }
                }
                
                let selectedCandidate = null;
                if (tier3Candidates.length > 0) {
                  tier3Candidates.sort((a, b) => b.altCount - a.altCount);
                  selectedCandidate = tier3Candidates[0];
                  log(`[copySegmentName] Selected TIER 3 candidate: segment ${selectedCandidate.segId} with ${selectedCandidate.altCount} alts`);
                } else if (tier2Candidates.length > 0) {
                  tier2Candidates.sort((a, b) => b.altCount - a.altCount);
                  selectedCandidate = tier2Candidates[0];
                  log(`[copySegmentName] Selected TIER 2 candidate: segment ${selectedCandidate.segId} with ${selectedCandidate.altCount} alts`);
                }
                
                if (selectedCandidate) {
                  const connectedSeg = selectedCandidate.seg;
                  const connectedSegId = selectedCandidate.segId;
                  const connectedStreetId = connectedSeg.primaryStreetId;
                  const connectedAltStreetIds = connectedSeg.alternateStreetIds || [];
                  let connectedAltNames = [];
                  
                  log(`[copySegmentName] Connected segment ${connectedSegId} has ${connectedAltStreetIds.length} alt street IDs: ${connectedAltStreetIds.join(', ')}`);
                for (const altId of connectedAltStreetIds) {
                    try {
                    const altStreet = await wmeSDK.DataModel.Streets.getById({ streetId: altId });
                      if (altStreet && altStreet.name) {
                        connectedAltNames.push({ name: altStreet.name, id: altId });
                        log(`[copySegmentName] Alt ID ${altId}: "${altStreet.name}"`);
                      } else {
                        log(`[copySegmentName] Alt ID ${altId}: Street not found or has no name yet`);
                      }
                    } catch (e) {
                      log(`[copySegmentName] Alt ID ${altId}: Error loading - ${e}`);
                    }
                }
                  log(`[copySegmentName] Successfully loaded names for ${connectedAltNames.length}/${connectedAltStreetIds.length} alt IDs`);
                  
                let newPrimaryStreetId = connectedStreetId;
                let newAltStreetIds = connectedAltStreetIds;
                const altSummary =
                  connectedAltNames.length > 0
                    ? `(Alts: ${connectedAltNames.map((a) => a.name).join(', ')})`
                      : connectedAltStreetIds.length > 0 
                      ? `(${connectedAltStreetIds.length} alt IDs: ${connectedAltStreetIds.join(', ')})`
                      : '';
                const copyMsg =
                  selectedSegStreetName === '' && selectedSegAltNames.length === 0
                    ? `Copied: <b>${selectedCandidate.streetName}</b> ${altSummary}`
                    : `Replaced: <b>${selectedCandidate.streetName}</b> ${altSummary}`;

                  if (options.setStreetCity) {
                  const emptyCity = await getOrCreateEmptyCity();
                  let primaryStreetInEmptyCity = await wmeSDK.DataModel.Streets.getStreet({
                      cityId: emptyCity.id,
                      streetName: selectedCandidate.streetName || '',
                    });
                    if (!primaryStreetInEmptyCity) {
                    primaryStreetInEmptyCity = await wmeSDK.DataModel.Streets.addStreet({
                        streetName: selectedCandidate.streetName || '',
                        cityId: emptyCity.id,
                      });
                    }
                    newPrimaryStreetId = primaryStreetInEmptyCity.id;
                    
                    let newAltStreetIdsInEmptyCity = [];
                  for (const altId of newAltStreetIds) {
                    const altStreet = await wmeSDK.DataModel.Streets.getById({ streetId: altId });
                      if (altStreet && altStreet.name) {
                      let altInEmptyCity = await wmeSDK.DataModel.Streets.getStreet({
                          cityId: emptyCity.id,
                          streetName: altStreet.name,
                        });
                        if (!altInEmptyCity) {
                        altInEmptyCity = await wmeSDK.DataModel.Streets.addStreet({
                            streetName: altStreet.name,
                            cityId: emptyCity.id,
                          });
                        }
                        newAltStreetIdsInEmptyCity.push(altInEmptyCity.id);
                      }
                  }
                    
                  await wmeSDK.DataModel.Segments.updateAddress({
                      segmentId: id,
                      addressData: {
                      primaryStreetId: newPrimaryStreetId,
                      alternateStreetIds: newAltStreetIdsInEmptyCity,
                      },
                    });
                  await pushCityNameAlert(emptyCity.id, alertMessageParts);
                    updatedCityName = true;
                  } else {
                  await wmeSDK.DataModel.Segments.updateAddress({
                      segmentId: id,
                      addressData: {
                      primaryStreetId: newPrimaryStreetId,
                      alternateStreetIds: newAltStreetIds,
                      },
                    });
                    if (connectedSeg.primaryStreetId) {
                    const connectedPrimaryStreet = await wmeSDK.DataModel.Streets.getById({ streetId: connectedSeg.primaryStreetId });
                      if (connectedPrimaryStreet) {
                      await pushCityNameAlert(connectedPrimaryStreet.cityId, alertMessageParts);
                    updatedCityName = true;
                  }
                    }
                  }
                  
                alertMessageParts.push(`Copied Name: ${copyMsg}`);
                  updatedSegmentName = true;
                  found = true;
                }
              }
              
              if (!found) {
                alertMessageParts.push(`Copied Name: <b>None (no connected segment with valid name)</b>`);
                updatedSegmentName = true;
              }
            } catch (error) {
              console.error('Error copying segment name:', error);
            }
          }
      });

   // Enable U-Turn if option is checked
      await runPhase(async () => {
        const seg = await wmeSDK.DataModel.Segments.getById({ segmentId: id });
        if (seg && (seg.isDrivable === false || isNonDrivableType(seg.roadType))) {
          log(`[EZRoad] Skipping U-turn update for Non-Drivable segment (roadType: ${seg.roadType})`);
          return;
        }
        
        if (options.enableUTurn) {
          async function switchSegmentUturnHybrid(direction = 'A') {
            if (typeof W === 'undefined' || !W.model || !W.model.getTurnGraph || !W.model.actionManager) {
              return 'failed';
            }

              try {
              if (!ensureWazeActionSetTurnLoaded()) {
                return 'failed';
                }

              if (!(await isTwoWaySegmentForUturn(id))) {
                return 'skipped';
              }
              
              const sdkSeg = await wmeSDK.DataModel.Segments.getById({ segmentId: id });
              if (!sdkSeg) {
                return 'failed';
              }
              
              const nodeId = direction === 'A' ? sdkSeg.fromNodeId : sdkSeg.toNodeId;
              if (!nodeId) {
                return 'failed';
              }
                
              if (!(await wmeSDK.DataModel.Turns.canEditTurnsThroughNode({ nodeId }))) {
                return 'skipped';
              }

              if (await wmeSDK.DataModel.Turns.isTurnAllowed({ fromSegmentId: id, nodeId, toSegmentId: id })) {
                  return 'already';
                }

              const wSeg = W.model.segments.getObjectById(id);
              const wNode = W.model.nodes.getObjectById(nodeId);
              if (!wSeg || !wNode) {
                return 'failed';
              }

              const turn = W.model.getTurnGraph().getTurnThroughNode(wNode, wSeg, wSeg);
              if (!turn) {
                return 'failed';
              }

                W.model.actionManager.add(
                  new WazeActionSetTurn(
                    W.model.getTurnGraph(),
                  turn.withTurnData(turn.getTurnData().withState(1)) // 1 = ALLOW
                  )
                );
                return 'enabled';
              } catch (e) {
              console.error('WME_EZRoads_Mod: U-turn error:', e);
              return 'failed';
            }
          }

          try {
            const sideAResult = await switchSegmentUturnHybrid('A');
            const sideBResult = await switchSegmentUturnHybrid('B');

            if (sideAResult === 'enabled' || sideBResult === 'enabled') {
              alertMessageParts.push(`U-Turn: <b>Allowed</b>`);
              updatedUTurn = true;
            } else if (sideAResult === 'already' || sideBResult === 'already') {
              alertMessageParts.push(`U-Turn: <b>Already Enabled</b>`);
              updatedUTurn = true;
            }
          } catch (error) {
            console.error('Error switching U-turn:', error);
          }
        }
    });
    } // end for (const origId of selection.ids)

    if (waitingForConfirmation) {
      log('[EZRoad] Waiting for user confirmation, exiting handleUpdate');
      return;
    }

      try {
      await updateUTurnPanel();
      } catch (e) {
        log(`[EZRoad] Error updating U-turn panel: ${e.message}`);
      }
      
    const finalIds = processedSegmentIds.length > 0 ? processedSegmentIds : selection.ids;
    for (const id of finalIds) {
        if (!alertMessageParts.some((part) => part.startsWith('City Name'))) {
        const seg = await wmeSDK.DataModel.Segments.getById({ segmentId: id });
          if (seg && seg.primaryStreetId) {
          const street = await wmeSDK.DataModel.Streets.getById({
              streetId: seg.primaryStreetId,
            });
            if (street) {
            await pushCityNameAlert(street.cityId, alertMessageParts);
              updatedCityName = true;
            }
          }
        }
    }

      const showAlert = () => {
        const updatedFeatures = [];
        if (updatedCityName) updatedFeatures.push(alertMessageParts.find((part) => part.startsWith('City')));
        if (updatedSegmentName) updatedFeatures.push(alertMessageParts.find((part) => part.startsWith('Copied Name')));
        if (updatedRoadType) updatedFeatures.push(alertMessageParts.find((part) => part.startsWith('Road Type')));
        if (updatedLockLevel) updatedFeatures.push(alertMessageParts.find((part) => part.startsWith('Lock Level')));
        if (updatedSpeedLimit) updatedFeatures.push(alertMessageParts.find((part) => part.startsWith('Speed Limit')));
        if (updatedPaved) updatedFeatures.push(alertMessageParts.find((part) => part.startsWith('Paved')));
      if (updatedSurface) updatedFeatures.push(alertMessageParts.find((part) => part.startsWith('Surface Type')));
        if (updatedUTurn) updatedFeatures.push(alertMessageParts.find((part) => part.startsWith('U-Turn')));
        const message = updatedFeatures.filter(Boolean).join(', ');
        if (message) {
          if (WazeToastr?.Alerts) {
            WazeToastr.Alerts.info(`${scriptName}`, `Segment updated with: ${message}`, false, false, 3000);
          } else {
            alert(`${scriptName} Segment updated (WazeToastr Alerts not available)`);
          }
        }
      };

    let didReselect = false;
    if (shouldApplySurface && hasSurfaceEligibleSegment) {
      const selectionChanged =
        finalIds.length !== selection.ids.length ||
        finalIds.some((fid, idx) => fid !== selection.ids[idx]);
      if (selectionChanged && finalIds.length > 0) {
        try {
          await wmeSDK.Editing.setSelection({ selection: { ids: finalIds, objectType: 'segment' } });
          didReselect = true;
        } catch (e) {
          log(`Reselect before surface apply skipped: ${e.message || e}`);
        }
      }
      const surfaceResult = await applySurfaceTypeDOM(targetSurfaceType);
      if (surfaceResult === 'updated') {
        alertMessageParts.push(`Surface Type: <b>${SURFACE_TYPES[targetSurfaceType]}</b>`);
        updatedSurface = true;
      } else if (surfaceResult === 'already') {
        alertMessageParts.push(`Surface Type: <b>${SURFACE_TYPES[targetSurfaceType]} exists. Skipping update.</b>`);
        updatedSurface = true;
      }
    }

    if (options.autosave && !_autoApplyInProgress) {
      await safeAutosave('Quick Update');
    }
            showAlert();

      // Refresh UI with updated status by reselecting the segments
    if (!didReselect && finalIds && finalIds.length > 0) {
      try {
        await wmeSDK.Editing.setSelection({ selection: { ids: finalIds, objectType: 'segment' } });
      } catch (e) {
        log(`Reselect after update skipped: ${e.message || e}`);
      }
    }
  };

  const constructSettings = () => {
    const localOptions = getOptions();
    let currentRoadType = localOptions.roadType;
    const update = (key, value) => {
      const options = getOptions();
      options[key] = value;
      localOptions[key] = value;
      saveOptions(options);
    };

    // Update lock level for a specific road type
    const updateLockLevel = (roadTypeId, lockLevel) => {
      const options = getOptions();
      const lockIndex = options.locks.findIndex((l) => l.id === roadTypeId);
      if (lockIndex !== -1) {
        options.locks[lockIndex].lock = lockLevel; // Keep as string to handle 'HRCS'
        localOptions.locks = options.locks;
        saveOptions(options);
        // Trigger preset list refresh if settings panel is open
        if ($('#ezroadsmod-presets-list').length) {
          $('#ezroadsmod-presets-list').trigger('refresh-presets');
        }
        if (WazeToastr?.Alerts) {
          WazeToastr.Alerts.success(`${scriptName}`, 'Lock Levels saved!', false, false, 1500);
        } else {
          alert(`${scriptName} Lock Levels saved!`);
        }
      }
    };

    // Update speed for a specific road type
    const updateSpeed = (roadTypeId, speed) => {
      const options = getOptions();
      const speedIndex = options.speeds.findIndex((s) => s.id === roadTypeId);
      let speedValue = parseInt(speed, 10);
      if (isNaN(speedValue)) {
        speedValue = -1;
      }
      log(`Updating speed for road type ${roadTypeId} to ${speedValue}`);
      if (speedIndex !== -1) {
        options.speeds[speedIndex].speed = speedValue;
        localOptions.speeds = options.speeds;
        saveOptions(options);
        // Trigger preset list refresh if settings panel is open
        if ($('#ezroadsmod-presets-list').length) {
          $('#ezroadsmod-presets-list').trigger('refresh-presets');
        }
        if (WazeToastr?.Alerts) {
          WazeToastr.Alerts.success(`${scriptName}`, 'Speed Values saved!', false, false, 1500);
        } else {
          alert(`${scriptName} Speed Values saved!`);
        }
      }
    };

    // Reset all options to defaults
    const resetOptions = () => {
      saveOptions(defaultOptions);
      // Refresh the page to reload settings
      window.location.reload();
    };

    // Checkbox option definitions
    const checkboxOptions = [
      {
        id: 'setStreet',
        text: 'Set Street Name to None',
        key: 'setStreet',
        tooltip: 'Sets the street name to None for selected segments. If unchecked, leaves the street name unchanged.',
      },
      {
        id: 'setStreetCity',
        text: 'Set city as none (uncheck to add auto)',
        key: 'setStreetCity',
        tooltip: 'If checked, sets the city to None for selected segments for both primary and alternate streets.. If unchecked, adds the available city name automatically to both primary and alt streets.',
      },
      {
        id: 'autosave',
        text: 'Autosave on Action',
        key: 'autosave',
        tooltip: 'Automatically saves after updating segments.',
      },
      {
        id: 'autoApplyToNewSegments',
        text: 'Auto-apply to new segments',
        key: 'autoApplyToNewSegments',
        tooltip: 'When enabled, any newly created segment is automatically updated using the currently active options (same logic as Quick Update Segment). Autosave is not performed for auto-applied updates.',
      },
      {
        id: 'unpaved',
        text: 'Set as Unpaved (Uncheck for Paved)',
        key: 'unpaved',
        tooltip: 'Sets the segment as unpaved. Uncheck to set as paved.',
      },
      {
        id: 'setLock',
        text: 'Set the lock level',
        key: 'setLock',
        tooltip: 'Sets the lock level for the selected road type. It also enables the lock level dropdown.',
      },
      {
        id: 'updateSpeed',
        text: 'Update speed limits',
        key: 'updateSpeed',
        tooltip: 'Updates the speed limit for the selected road type. it also enables the speed input field.',
      },
      {
        id: 'enableUTurn',
        text: 'Enable U-Turn',
        key: 'enableUTurn',
        tooltip: 'Enables U-turns at both ends of the selected two-way segment(s) when Quick Update is triggered (one-way segments are skipped).',
      },
      {
        id: 'copySegmentName',
        text: 'Copy connected Segment Name',
        key: 'copySegmentName',
        tooltip: "Copies the name and city from a connected segment to the selected segment. If 'Set city as none' is enabled, the city will be set to none regardless of the copied value.",
      },
      {
        id: 'copySegmentAttributes',
        text: 'Copy Connected Segment Attribute',
        key: 'copySegmentAttributes',
        tooltip:
          'Copies all major attributes (road type, lock level, speed limits, paved/unpaved status, primary and alternate street names, and city) from a connected segment. When enabled, it overrides all other options except Autosave. Use shortcut key or (Quick Update Segment) to apply.',
      },
      {
        id: 'showSegmentLength',
        text: 'Show Segment Length <=20m',
        key: 'showSegmentLength',
        tooltip: 'Displays segment length in an orange circle with white font for segments 20 meters or shorter in the visible map area.',
      },
      {
        id: 'checkGeometryIssues',
        text: 'Check Geometry issues near node',
        key: 'checkGeometryIssues',
        tooltip: 'Checks if any intermediate geometry nodes are too close to the start or end nodes. Configure threshold distance below. Displays a pin icon if an issue is found.',
      },
      {
        id: 'restrictExceptMotorbike',
        text: 'Restrict except Motorbike (Auto)',
        key: 'restrictExceptMotorbike',
        tooltip: 'Automatically adds motorbike-only vehicle restrictions via the WME SDK. Applies to the entire segment in both directions, all day. Uses a BLOCKED restriction with a FREE exemption for motorcycles, so only motorcycles are allowed. May use shortcut key or (Quick Update Segment) to apply.',
      },
      {
        id: 'updateLanes',
        text: 'Enable Road Width (No of Lanes) buttons',
        key: 'updateLanes',
        tooltip: 'Shows lane count buttons (0-8) in the edit panel. Click a number to set the number of lanes for both directions on selected segments.',
      },
      {
        id: 'validateNodeConnection',
        text: 'Validate Node Connection',
        key: 'validateNodeConnection',
        tooltip: 'Checks if a segment\'s A or B node is disconnected (no other segments attached) but is within the threshold distance of another segment\'s geometry. Displays a warning icon at flagged nodes.',
      },
      ...(isBeta
        ? [
            {
              id: 'rememberLastSurfaceType',
              text: 'Remember last surface type (Beta)',
              key: 'rememberLastSurfaceType',
              tooltip:
                'Remembers the last clicked surface type in WME Beta and applies it on Quick Update Segment (button or shortcut), road-type chip clicks, and Auto-apply to new segments.',
            },
          ]
        : []),
    ];

    // Helper function to create road type rows
    const createRadioButton = (roadType) => {
      const id = `road-${roadType.id}`;
      const isChecked = localOptions.roadType === roadType.value;
      const lockSetting = localOptions.locks.find((l) => l.id === roadType.id) || { id: roadType.id, lock: '1' };
      const speedSetting = localOptions.speeds.find((s) => s.id === roadType.id) || { id: roadType.id, speed: 40 };

      const div = $(`<div class="wme-ez-road-row">
                <input type="radio" id="${id}" name="defaultRoad" data-road-value="${roadType.value}" ${isChecked ? 'checked' : ''}>
            <label class="wme-ez-road-label" for="${id}">${roadTypeName(roadType)}</label>
            <select id="lock-level-${roadType.id}" class="road-lock-level wme-ez-select" data-road-id="${roadType.id}" ${!localOptions.setLock ? 'disabled' : ''}>
                    ${locks.map((lock) => `<option value="${lock.value}" ${lockSetting.lock === lock.value ? 'selected' : ''}>${lock.value === 'HRCS' ? 'HRCS' : 'L' + lock.value}</option>`).join('')}
                </select>
            <input type="number" id="speed-${roadType.id}" class="road-speed wme-ez-num" data-road-id="${roadType.id}"
                       value="${speedSetting.speed}" min="-1" ${!localOptions.updateSpeed ? 'disabled' : ''}>
        </div>`);

      div.find('input[type="radio"]').on('change', () => {
        update('roadType', roadType.value);
        currentRoadType = roadType.value;
      });

      div.find('select').on('change', function () {
        updateLockLevel(roadType.id, $(this).val());
      });

      div.find('input.road-speed').on('change', function () {
        const speedValue = parseInt($(this).val(), 10);
        if (isNaN(speedValue)) {
          $(this).val(0);
          updateSpeed(roadType.id, 0);
        } else {
          updateSpeed(roadType.id, speedValue);
        }
      });

      return div;
    };

    // Helper function to create leaf checkbox rows (binds 'change' on <input> only — never double-fires on label click)
    const createCheckbox = (option, onStateChanged) => {
      const isChecked = localOptions[option.key];
      const otherClass =
        option.key !== 'autosave' &&
        option.key !== 'copySegmentAttributes' &&
        option.key !== 'showSegmentLength' &&
        option.key !== 'checkGeometryIssues' &&
        option.key !== 'validateNodeConnection' &&
        option.key !== 'restrictExceptMotorbike' &&
        option.key !== 'updateLanes' &&
        option.key !== 'autoApplyToNewSegments' &&
        option.key !== 'rememberLastSurfaceType'
          ? 'ezroadsmod-other-checkbox'
          : '';
      const attrClass = option.key === 'copySegmentAttributes' ? 'ezroadsmod-attr-checkbox' : '';

      const div = $(`<div class="wme-layer-row">
        <input type="checkbox" id="${option.id}" name="${option.id}" class="wme-checkbox ${otherClass} ${attrClass}" ${isChecked ? 'checked' : ''} title="${option.tooltip || ''}">
        <label class="wme-layer-label" for="${option.id}" title="${option.tooltip || ''}">${option.text}</label>
  </div>`);

      div.find('input[type="checkbox"]').on('change', function () {
        const checked = $(this).prop('checked');

        // Mutually exclusive logic for setStreet and copySegmentName
        if (option.key === 'setStreet' && checked) {
          $('#copySegmentName').prop('checked', false);
          update('copySegmentName', false);
        }
        if (option.key === 'copySegmentName' && checked) {
          $('#setStreet').prop('checked', false);
          update('setStreet', false);
        }

        // Mutual exclusion logic for copySegmentAttributes and other checkboxes
        if (option.key === 'copySegmentAttributes') {
          if (checked) {
            $('.ezroadsmod-other-checkbox').each(function () {
              $(this).prop('checked', false);
              const key = $(this).attr('id');
              update(key, false);
            });
            update('copySegmentAttributes', true);
          } else {
            update('copySegmentAttributes', false);
          }
        } else if (
          option.key !== 'autosave' &&
          option.key !== 'showSegmentLength' &&
          option.key !== 'checkGeometryIssues' &&
          option.key !== 'validateNodeConnection' &&
          option.key !== 'restrictExceptMotorbike' &&
          option.key !== 'updateLanes' &&
          option.key !== 'autoApplyToNewSegments' &&
          option.key !== 'rememberLastSurfaceType'
        ) {
          if (checked) {
            $('#copySegmentAttributes').prop('checked', false);
            update('copySegmentAttributes', false);
          }
          update(option.key, checked);
        } else {
          update(option.key, checked);
        }

        if (option.key === 'setLock') {
          $('.road-lock-level').prop('disabled', !checked);
        }
        if (option.key === 'updateSpeed') {
          $('.road-speed').prop('disabled', !checked);
          log('Speed update option changed to: ' + checked);
        }

        if (option.key === 'showSegmentLength' || option.key === 'checkGeometryIssues' || option.key === 'validateNodeConnection' || option.key === 'copySegmentAttributes') {
          handleSegmentLengthToggle();
        }
        if (option.key === 'rememberLastSurfaceType' && isBeta) {
          updateSurfaceTypeVisuals();
        }

        if (typeof onStateChanged === 'function') {
          onStateChanged();
        }
      });

      return div;
    };

    // Inject unified, theme-aware styles once into document.head (id-guarded)
    const injectEZPanelStyles = () => {
      if (document.getElementById('wme-ez-panel-styles')) return;
      const styleEl = document.createElement('style');
      styleEl.id = 'wme-ez-panel-styles';
      styleEl.textContent = `
        /* Panel root */
        .wme-script-panel.wme-ez-panel {
                box-sizing: border-box;
          padding: 4px;
          font-family: inherit;
          font-size: 11px;
          line-height: 1.45;
          color: var(--content_default, #333);
            }
        .wme-script-panel.wme-ez-panel *,
        .wme-script-panel.wme-ez-panel *::before,
        .wme-script-panel.wme-ez-panel *::after {
                box-sizing: border-box;
            }

        /* House crimson header */
        .wme-ez-panel .wme-header {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 6px;
          padding: 7px 9px;
          margin-bottom: 6px;
          border-radius: 6px;
          background: linear-gradient(135deg, #DC143C 0%, #7d0b22 100%);
          color: #fff;
        }
        .wme-ez-panel .wme-header-title {
          flex: 1 1 auto;
          min-width: 0;
          font-size: 12px;
          font-weight: 700;
          letter-spacing: .3px;
          color: #fff;
          text-decoration: none;
          overflow: hidden;
          text-overflow: ellipsis;
          white-space: nowrap;
        }
        .wme-ez-panel .wme-header-title:hover {
          text-decoration: underline;
          color: #fff;
        }
        .wme-ez-panel .wme-header-version {
          flex: none;
          font-size: 9px;
          font-weight: 500;
          color: rgba(255, 255, 255, .9);
        }

        /* Compact keybind hint strip */
        .wme-ez-panel .wme-ez-keybind-bar {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 6px;
          padding: 4px 8px;
                margin-bottom: 8px;
          border: 1px solid var(--hairline, #dadce0);
          border-left: 3px solid #29B6F6;
          border-radius: 5px;
          background: var(--surface_default, #f8f9fa);
          font-size: 10px;
          color: var(--content_p2, #5f6368);
        }
        .wme-ez-panel .wme-ez-keybind-bar kbd {
          padding: 1px 5px;
          border: 1px solid var(--hairline, #dadce0);
          border-radius: 3px;
          background: var(--background_default, #fff);
          color: var(--content_p1, #202124);
          font-size: 10px;
          font-weight: 600;
        }

        /* Multi-tab navigation bar (Mode B) */
        .wme-ez-panel .wme-tabs {
          display: flex;
          gap: 4px;
          margin: 0 0 8px;
          padding: 3px;
          border: 1px solid var(--hairline, #dadce0);
          border-radius: 8px;
          background: var(--background_default, #fff);
        }
        .wme-ez-panel .wme-tabs > button.wme-tab {
          flex: 1 1 0;
          min-width: 0;
          box-sizing: border-box;
          padding: 6px 4px;
          border: none;
          border-radius: 6px;
          background: transparent;
          color: var(--content_p1, #202124);
          font-family: inherit;
          font-size: 10px;
          font-weight: 700;
          letter-spacing: .4px;
          text-transform: uppercase;
          line-height: 1.2;
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
          cursor: pointer;
          appearance: none;
          -webkit-appearance: none;
          transition: background-color .15s, color .15s;
        }
        .wme-ez-panel .wme-tabs > button.wme-tab:hover {
          background: var(--surface_default, #f8f9fa);
        }
        .wme-ez-panel .wme-tabs > button.wme-tab:focus-visible {
          outline: 2px solid var(--primary, #0073e6);
          outline-offset: 1px;
        }
        .wme-ez-panel .wme-tabs > button.wme-tab.wme-tab-active {
          background: var(--primary, #0073e6);
          color: var(--on_primary, #fff);
        }
        .wme-ez-panel .wme-tab-pane[hidden] {
          display: none;
        }

        /* Cards & collapsible headers with cyan accent bar */
        .wme-ez-panel .wme-card {
          padding: 6px 8px;
          margin-bottom: 6px;
          border: 1px solid var(--hairline, #dadce0);
          border-radius: 6px;
          background: var(--background_default, #fff);
        }
        .wme-ez-panel .wme-card-header {
                display: flex;
                align-items: center;
          gap: 6px;
          padding: 4px 6px;
          margin: -2px -2px 6px;
          border-radius: 4px;
          border-left: 3px solid #29B6F6;
          background: var(--surface_default, #f8f9fa);
          user-select: none;
        }
        .wme-ez-panel .wme-card-collapsible > .wme-card-header {
          cursor: pointer;
        }
        .wme-ez-panel .wme-card-collapsible > .wme-card-header:hover .wme-card-title {
          text-decoration: underline;
        }
        .wme-ez-panel .wme-card-header:focus-visible {
          outline: 2px solid var(--primary, #0073e6);
          outline-offset: 2px;
          border-radius: 3px;
        }
        .wme-ez-panel .wme-card-title {
          flex: 1 1 auto;
          min-width: 0;
          font-size: 10px;
          font-weight: 700;
          letter-spacing: .5px;
          text-transform: uppercase;
          color: var(--content_p1, #202124);
          overflow: hidden;
          text-overflow: ellipsis;
          white-space: nowrap;
        }
        .wme-ez-panel .wme-card-count {
          flex: none;
          font-size: 9px;
          font-weight: 600;
          color: var(--content_p2, #5f6368);
        }
        .wme-ez-panel .wme-caret {
          flex: none;
          width: 10px;
          text-align: center;
          font-size: 10px;
          line-height: 1;
          color: #29B6F6;
        }
        .wme-ez-panel .wme-card-collapsed > .wme-card-header {
          margin-bottom: -2px;
        }
        .wme-ez-panel .wme-card-collapsed > .wme-card-body {
          display: none;
        }

        /* Road Type table rows */
        .wme-ez-panel .wme-ez-road-head {
          display: flex;
          align-items: center;
          gap: 4px;
          padding: 0 2px 4px;
          margin-bottom: 4px;
          border-bottom: 1px solid var(--hairline, #dadce0);
          font-size: 9px;
          font-weight: 700;
          letter-spacing: .4px;
          text-transform: uppercase;
          color: var(--content_p2, #5f6368);
        }
        .wme-ez-panel .wme-ez-road-row {
          display: flex;
          align-items: center;
          gap: 6px;
          padding: 2px 3px;
          margin-bottom: 2px;
                border-radius: 4px;
        }
        .wme-ez-panel .wme-ez-road-row:hover {
          background: var(--surface_default, #f8f9fa);
        }
        .wme-ez-panel .wme-ez-road-row > input[type="radio"] {
          flex: 0 0 auto;
          width: 14px !important;
          height: 14px !important;
          min-width: 14px;
          margin: 0 !important;
          padding: 0 !important;
                cursor: pointer;
          accent-color: var(--primary, #0073e6);
        }
        .wme-ez-panel .wme-ez-road-label {
          flex: 1 1 auto;
          min-width: 0;
          margin: 0;
          font-size: 10.5px;
          color: var(--content_p1, #202124);
          cursor: pointer;
          user-select: none;
          overflow: hidden;
          text-overflow: ellipsis;
          white-space: nowrap;
        }
        .wme-ez-panel select.wme-ez-select,
        .wme-ez-panel input.wme-ez-num,
        .wme-ez-panel input.wme-ez-input {
          height: 22px;
          padding: 1px 4px;
          border: 1px solid var(--hairline, #dadce0);
          border-radius: 4px;
          background: var(--surface_default, #f8f9fa);
          color: var(--content_p1, #202124);
          font-family: inherit;
          font-size: 10px;
          line-height: 1.2;
        }
        .wme-ez-panel select.wme-ez-select {
          width: 66px;
          flex: none;
        }
        .wme-ez-panel input.wme-ez-num {
          width: 48px;
          flex: none;
          text-align: center;
        }
        .wme-ez-panel input.wme-ez-input {
          width: 100%;
          height: 26px;
          padding: 3px 6px;
          font-size: 10.5px;
        }
        .wme-ez-panel select.wme-ez-select:disabled,
        .wme-ez-panel input.wme-ez-num:disabled {
          opacity: .45;
          cursor: not-allowed;
        }

        /* Leaf checkbox rows */
        .wme-ez-panel .wme-layer-row {
          display: flex;
          align-items: center;
          gap: 8px;
          min-height: 20px;
          margin: 0 0 3px;
          padding: 2px 3px;
          border-radius: 3px;
        }
        .wme-ez-panel .wme-layer-row:hover {
          background: var(--surface_default, #f8f9fa);
        }
        .wme-ez-panel .wme-layer-row:last-child {
          margin-bottom: 0;
        }
        .wme-ez-panel .wme-layer-row > input.wme-checkbox {
          flex: 0 0 auto;
          box-sizing: border-box;
          width: 14px !important;
          height: 14px !important;
          min-width: 14px;
          margin: 0 !important;
          padding: 0 !important;
          cursor: pointer;
          accent-color: var(--primary, #0073e6);
        }
        .wme-ez-panel .wme-layer-label {
          flex: 1 1 auto;
          min-width: 0;
          margin: 0;
          font-size: 10.5px;
          line-height: 1.3;
          color: var(--content_p1, #202124);
          cursor: pointer;
          user-select: none;
        }

        /* Sub-option indented numeric row */
        .wme-ez-panel .wme-ez-subrow {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 6px;
          margin: 0 0 5px 20px;
          padding: 3px 6px;
          border-left: 2px solid #29B6F6;
          border-radius: 3px;
          background: var(--surface_default, #f8f9fa);
        }
        .wme-ez-panel .wme-ez-subrow label {
          margin: 0;
          font-size: 10px;
          color: var(--content_p2, #5f6368);
        }

        /* Buttons */
        .wme-ez-panel .wme-btn-row {
          display: flex;
          gap: 5px;
          margin-bottom: 6px;
        }
        .wme-ez-panel .wme-btn {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          width: 100%;
          padding: 6px 10px;
          margin: 0;
          border: none;
          border-radius: 5px;
          font-family: inherit;
          font-size: 11px;
          font-weight: 600;
          line-height: 1.2;
          text-align: center;
          color: var(--on_primary, #fff);
          cursor: pointer;
          transition: background-color .15s, opacity .15s;
        }
        .wme-ez-panel .wme-btn:disabled {
          opacity: .5;
          cursor: not-allowed;
        }
        .wme-ez-panel .wme-btn-sm {
          width: auto;
          padding: 3px 8px;
          font-size: 10px;
        }
        .wme-ez-panel .wme-btn-primary {
          background: var(--primary, #0073e6);
          color: var(--on_primary, #fff);
        }
        .wme-ez-panel .wme-btn-primary:hover:not(:disabled) {
          background: var(--primary_variant, #0052a3);
        }
        .wme-ez-panel .wme-btn-secondary {
          background: var(--surface_variant, #f0f1f3);
          color: var(--content_p1, #202124);
          border: 1px solid var(--hairline, #dadce0);
        }
        .wme-ez-panel .wme-btn-secondary:hover:not(:disabled) {
          background: var(--surface_default, #f8f9fa);
        }
        .wme-ez-panel .wme-btn-danger {
          background: #E57373;
          color: #fff;
        }
        .wme-ez-panel .wme-btn-danger:hover:not(:disabled) {
          background: #D32F2F;
        }

        /* Preset items */
        .wme-ez-panel .wme-ez-preset-item {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 6px;
          margin-bottom: 4px;
          padding: 5px 6px;
          border: 1px solid var(--hairline, #dadce0);
          border-radius: 5px;
          background: var(--surface_default, #f8f9fa);
        }
        .wme-ez-panel .wme-ez-preset-meta {
          min-width: 0;
          flex: 1 1 auto;
          overflow: hidden;
          text-overflow: ellipsis;
          white-space: nowrap;
          color: var(--content_p1, #202124);
        }
        .wme-ez-panel .wme-ez-preset-date {
          font-size: 9.5px;
          color: var(--content_p2, #5f6368);
          margin-left: 4px;
        }
        .wme-ez-panel .wme-ez-preset-badge {
          display: inline-block;
          padding: 1px 5px;
          margin-right: 4px;
          border-radius: 3px;
          background: #8BC34A;
          color: #fff;
          font-size: 9px;
          font-weight: 700;
        }
        .wme-ez-panel .wme-ez-preset-actions {
          display: flex;
          align-items: center;
          gap: 3px;
          flex: none;
        }
        .wme-ez-panel .wme-status {
          font-size: 10px;
          font-style: italic;
          color: var(--content_p2, #5f6368);
        }

        /* Edit-panel injected controls (lane buttons & node U-turn dark override) */
            .ezroad-lane-buttons-container {
                display: flex;
                align-items: center;
                gap: 2px;
                padding: 4px 5px;
                margin: 2px 0;
                flex-wrap: wrap;
          border: 1px solid var(--hairline, #dadce0);
                border-radius: 6px;
          background: var(--surface_default, #f8f9fa);
          color: var(--content_p1, #202124);
            }
            .ezroad-lane-buttons-container .ezroad-lane-label {
                font-size: 12px;
                font-weight: 600;
                margin-right: 6px;
                white-space: nowrap;
                min-width: 40px;
          color: var(--content_p1, #202124);
            }
            .ezroad-lane-buttons-container wz-checkable-chip.ezroad-lane-chip {
                margin: 0;
            }
        [wz-theme="dark"] #ezroad-uturns-disallow-btn,
        [wz-theme="dark"] #ezroad-uturns-allow-btn {
          --wz-button-background-color: var(--always_dark_surface_default) !important;
        }
        /* Edit-panel Beta surface type indicator (remembered auto-apply surface) */
        .ezroad-surface-label-row {
          display: flex;
          align-items: center;
          flex-wrap: wrap;
          gap: 4px;
        }
        .ezroad-surface-badge {
          display: inline-flex;
          align-items: center;
          margin-left: auto;
          padding: 1px 6px;
          border-radius: 10px;
          background: var(--primary, #0073e6);
          color: var(--on_primary, #fff);
          font-size: 9.5px;
          font-weight: 600;
          line-height: 1.3;
          white-space: nowrap;
        }
        [data-testid="segment-surface-control"] wz-checkable-chip.ezroad-surface-remembered {
          position: relative;
          outline: 2px dashed var(--primary, #0073e6);
          outline-offset: 1px;
          border-radius: 8px;
        }
        [data-testid="segment-surface-control"] wz-checkable-chip.ezroad-surface-remembered::after {
          content: '';
          position: absolute;
          top: -3px;
          right: -3px;
          width: 7px;
          height: 7px;
          border-radius: 50%;
          background: var(--primary, #0073e6);
          border: 1px solid var(--background_default, #fff);
          pointer-events: none;
          z-index: 2;
        }
      `;
      (document.head || document.documentElement).appendChild(styleEl);
    };

    // -- Set up the tab for the script (Mode B: 3-tab layout — Roads / Options / Presets)
    wmeSDK.Sidebar.registerScriptTab().then(({ tabLabel, tabPane }) => {
      const isBetabuild = /beta/i.test(scriptName);
      tabLabel.textContent = isBetabuild ? 'EZRoads Mod🅱️' : 'EZRoads Mod';
      tabLabel.title = `${scriptName} v${scriptVersion}`;

      injectEZPanelStyles();

      tabPane.innerHTML = '<div id="ezroadsmod-settings" class="wme-script-panel wme-ez-panel"></div>';
      const scriptContentPane = $('#ezroadsmod-settings');

      // --- 1. House Crimson Header ---
      const quickUpdateCombo = getOptions().sdkShortcuts?.QuickUpdate?.combo || null;
      const header = $(`<div class="wme-header">
        <a class="wme-header-title" href="${forumURL}" target="_blank" rel="noopener noreferrer">${scriptName}</a>
        <span class="wme-header-version">v${scriptVersion}</span>
      </div>
      <div class="wme-ez-keybind-bar" title="Configure shortcuts in WME Settings → Keyboard Shortcuts">
        <span>Quick Update Keybind</span>
        <span>${quickUpdateCombo ? `<kbd>${quickUpdateCombo}</kbd>` : '<i>Set in WME Shortcuts</i>'}</span>
		</div>`);
      scriptContentPane.append(header);

      // --- 2. Multi-Tab Navigation Bar (persisted) ---
      const ACTIVE_TAB_KEY = 'WME_EZRoads_Mod_ActiveTab';
      const COLLAPSED_KEY = 'WME_EZRoads_Mod_CollapsedCards';
      const savedTab = window.localStorage.getItem(ACTIVE_TAB_KEY) || 'roads';
      let collapsedState = {};
      try {
        collapsedState = JSON.parse(window.localStorage.getItem(COLLAPSED_KEY)) || {};
      } catch (e) {
        collapsedState = {};
      }
      const saveCollapsedState = () => {
        try {
          window.localStorage.setItem(COLLAPSED_KEY, JSON.stringify(collapsedState));
        } catch (e) {}
      };

      const tabBar = $(`<div class="wme-tabs" role="tablist">
        <button class="wme-tab" type="button" role="tab" data-tab="roads" aria-controls="wme-ez-pane-roads">Roads</button>
        <button class="wme-tab" type="button" role="tab" data-tab="options" aria-controls="wme-ez-pane-options">Options</button>
        <button class="wme-tab" type="button" role="tab" data-tab="presets" aria-controls="wme-ez-pane-presets">Presets</button>
      </div>`);
      scriptContentPane.append(tabBar);

      const paneRoads = $('<div id="wme-ez-pane-roads" class="wme-tab-pane" role="tabpanel"></div>');
      const paneOptions = $('<div id="wme-ez-pane-options" class="wme-tab-pane" role="tabpanel"></div>');
      const panePresets = $('<div id="wme-ez-pane-presets" class="wme-tab-pane" role="tabpanel"></div>');
      scriptContentPane.append(paneRoads, paneOptions, panePresets);

      const panesByKey = { roads: paneRoads, options: paneOptions, presets: panePresets };
      const activateTab = (tabKey) => {
        const key = panesByKey[tabKey] ? tabKey : 'roads';
        tabBar.find('button.wme-tab').each(function () {
          const isTarget = $(this).data('tab') === key;
          $(this)
            .toggleClass('wme-tab-active', isTarget)
            .attr('aria-selected', isTarget ? 'true' : 'false')
            .attr('tabindex', isTarget ? '0' : '-1');
        });
        Object.keys(panesByKey).forEach((k) => {
          panesByKey[k].prop('hidden', k !== key);
        });
        try {
          window.localStorage.setItem(ACTIVE_TAB_KEY, key);
        } catch (e) {}
      };

      tabBar.on('click', 'button.wme-tab', function () {
        activateTab($(this).data('tab'));
      });
      activateTab(savedTab);

      // Helper to build a collapsible card with persisted state & keyboard toggle
      const createCollapsibleCard = (storageKey, titleText, initialCountText = '') => {
        const isCollapsed = collapsedState[storageKey] === true;
        const card = $(`<div class="wme-card wme-card-collapsible${isCollapsed ? ' wme-card-collapsed' : ''}">
          <div class="wme-card-header" role="button" tabindex="0" aria-expanded="${!isCollapsed}">
            <span class="wme-caret">${isCollapsed ? '▸' : '▾'}</span>
            <span class="wme-card-title">${titleText}</span>
            ${initialCountText !== null ? `<span class="wme-card-count">${initialCountText}</span>` : ''}
        </div>
          <div class="wme-card-body"></div>
        </div>`);

        const toggleCard = () => {
          const nowCollapsed = !card.hasClass('wme-card-collapsed');
          card.toggleClass('wme-card-collapsed', nowCollapsed);
          card.find('> .wme-card-header').attr('aria-expanded', String(!nowCollapsed));
          card.find('> .wme-card-header > .wme-caret').text(nowCollapsed ? '▸' : '▾');
          collapsedState[storageKey] = nowCollapsed;
          saveCollapsedState();
        };

        card.find('> .wme-card-header')
          .on('click', toggleCard)
          .on('keydown', (e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              toggleCard();
            }
          });

        return { card, body: card.find('> .wme-card-body'), countEl: card.find('> .wme-card-header > .wme-card-count') };
      };

      // --- TAB 1: ROADS ---
      const roadsCard = $(`<div class="wme-card">
        <div class="wme-card-header">
          <span class="wme-card-title">Road Type, Lock &amp; Speed</span>
        </div>
        <div class="wme-card-body">
          <div class="wme-ez-road-head">
            <span style="flex:1 1 auto;">Road Type</span>
            <span style="width:66px; text-align:center;">Lock</span>
            <span style="width:48px; text-align:center;">Speed</span>
          </div>
        <div id="road-type-options"></div>
        </div>
        </div>`);
      const roadTypeOptions = roadsCard.find('#road-type-options');
      roadTypes.forEach((roadType) => {
        roadTypeOptions.append(createRadioButton(roadType));
      });
      paneRoads.append(roadsCard);

      // --- TAB 2: OPTIONS (3 collapsible cards with live Active/Total badges) ---
      const optionGroups = [
        {
          storageKey: 'grp_updates',
          title: 'Segment Updates',
          keys: ['setStreet', 'setStreetCity', 'unpaved', 'setLock', 'updateSpeed', 'enableUTurn', 'copySegmentName', 'copySegmentAttributes', 'restrictExceptMotorbike'],
        },
        {
          storageKey: 'grp_validation',
          title: 'Validation & Overlays',
          keys: ['showSegmentLength', 'checkGeometryIssues', 'validateNodeConnection'],
        },
        {
          storageKey: 'grp_workflow',
          title: 'Workflow & Edit Panel',
          keys: ['autosave', 'autoApplyToNewSegments', 'updateLanes', ...(isBeta ? ['rememberLastSurfaceType'] : [])],
        },
      ];

      const groupCountRefreshers = [];
      const refreshAllGroupCounts = () => {
        groupCountRefreshers.forEach((fn) => fn());
      };
      window._ezroadRefreshCounts = refreshAllGroupCounts;

      optionGroups.forEach((group) => {
        const groupOpts = group.keys
          .map((k) => checkboxOptions.find((o) => o.key === k))
          .filter(Boolean);
        const { card, body, countEl } = createCollapsibleCard(group.storageKey, group.title, '');

        const updateCount = () => {
          const optsNow = getOptions();
          const active = groupOpts.filter((o) => Boolean(optsNow[o.key])).length;
          countEl.text(`${active}/${groupOpts.length}`);
        };
        groupCountRefreshers.push(updateCount);

        groupOpts.forEach((option) => {
          body.append(createCheckbox(option, refreshAllGroupCounts));

        if (option.key === 'checkGeometryIssues') {
            const geometryThresholdDiv = $(`<div class="wme-ez-subrow">
              <label for="geometryIssueThreshold">Threshold distance (m)</label>
              <input type="number" id="geometryIssueThreshold" class="wme-ez-num" min="0.1" max="10" step="0.1" value="${
          localOptions.geometryIssueThreshold || 2
              }" title="Distance in meters to check for geometry nodes near segment endpoints">
      </div>`);
            geometryThresholdDiv.find('input').on('change', function () {
        let thresholdValue = parseFloat($(this).val());
        if (isNaN(thresholdValue) || thresholdValue < 0.1) {
          thresholdValue = 2;
          $(this).val(2);
        } else if (thresholdValue > 10) {
          thresholdValue = 10;
          $(this).val(10);
        }
        update('geometryIssueThreshold', thresholdValue);
              if (getOptions().checkGeometryIssues) {
          rebuildSegmentLengthDisplay();
        }
      });
            body.append(geometryThresholdDiv);
          }

          if (option.key === 'validateNodeConnection') {
            const connectionRadiusDiv = $(`<div class="wme-ez-subrow">
              <label for="connectionCheckRadius">Connection check radius (m)</label>
              <input type="number" id="connectionCheckRadius" class="wme-ez-num" min="1" max="20" step="0.5" value="${
                localOptions.connectionCheckRadius || 5
              }" title="Radius in meters to check if a disconnected node is near another segment">
            </div>`);
            connectionRadiusDiv.find('input').on('change', function () {
        let radiusValue = parseFloat($(this).val());
        if (isNaN(radiusValue) || radiusValue < 1) {
          radiusValue = 5;
          $(this).val(5);
        } else if (radiusValue > 20) {
          radiusValue = 20;
          $(this).val(20);
        }
        update('connectionCheckRadius', radiusValue);
              if (getOptions().validateNodeConnection) {
          rebuildSegmentLengthDisplay();
        }
      });
            body.append(connectionRadiusDiv);
          }
        });

        updateCount();
        paneOptions.append(card);
      });

      // --- TAB 3: PRESETS, EXPORT/IMPORT & RESET ---
      const presetsCardObj = createCollapsibleCard('grp_presets', 'Custom Lock/Speed Presets', '');
      presetsCardObj.body.append(`
        <div class="wme-btn-row">
          <input id="ezroadsmod-preset-name" class="wme-ez-input" type="text" placeholder="Preset name">
          <button id="ezroadsmod-save-preset-btn" class="wme-btn wme-btn-primary wme-btn-sm" type="button">Save</button>
          </div>
        <div id="ezroadsmod-presets-list"></div>
      `);
      panePresets.append(presetsCardObj.card);

      const refreshPresetsList = () => {
        const presets = getCustomPresets();
        const presetsListDiv = presetsCardObj.body.find('#ezroadsmod-presets-list');
        presetsListDiv.empty();

        const presetNames = Object.keys(presets);
        presetsCardObj.countEl.text(`${presetNames.length}`);
        const currentPresetName = getCurrentPresetName();
        const isModified = isCurrentPresetModified();

        if (presetNames.length === 0) {
          presetsListDiv.append('<div class="wme-status">No presets saved.</div>');
          return;
        }

        presetNames.forEach((presetName) => {
          const presetData = presets[presetName];
          const savedDate = presetData.savedAt ? new Date(presetData.savedAt).toLocaleDateString() : 'Unknown';
          const isCurrent = currentPresetName === presetName && !isModified;
          const currentIndicator = isCurrent ? '<span class="wme-ez-preset-badge">Current</span>' : '';

          const presetDiv = $(`
            <div class="wme-ez-preset-item">
              <div class="wme-ez-preset-meta" title="${presetName} (${savedDate})">
                  <strong>${presetName}</strong>
                <span class="wme-ez-preset-date">(${savedDate})</span>
                </div>
              <div class="wme-ez-preset-actions">
                  ${currentIndicator}
                <button class="ezroadsmod-load-preset-btn wme-btn wme-btn-secondary wme-btn-sm" type="button" data-preset-name="${presetName}">Load</button>
                <button class="ezroadsmod-delete-preset-btn wme-btn wme-btn-danger wme-btn-sm" type="button" data-preset-name="${presetName}">Delete</button>
                </div>
              </div>
          `);
          presetsListDiv.append(presetDiv);
        });
      };

      refreshPresetsList();
      presetsCardObj.body.find('#ezroadsmod-presets-list').on('refresh-presets', refreshPresetsList);

      presetsCardObj.body.on('click', '#ezroadsmod-save-preset-btn', function () {
        const presetName = presetsCardObj.body.find('#ezroadsmod-preset-name').val().trim();
        if (!presetName) {
          alert('Please enter a preset name.');
          return;
        }
        const presets = getCustomPresets();
        if (presets[presetName]) {
          if (!confirm(`Preset "${presetName}" already exists. Overwrite it?`)) return;
          }
        if (saveCustomPreset(presetName)) {
          presetsCardObj.body.find('#ezroadsmod-preset-name').val('');
          refreshPresetsList();
          if (WazeToastr?.Alerts) {
            WazeToastr.Alerts.success(`${scriptName}`, `Preset "${presetName}" saved!`, false, false, 2000);
          } else {
            alert(`${scriptName} Preset "${presetName}" saved!`);
          }
        }
      });

      presetsCardObj.body.on('click', '.ezroadsmod-load-preset-btn', function () {
        const presetName = $(this).data('preset-name');
        if (loadCustomPreset(presetName)) {
          const options = getOptions();
          localOptions.locks = options.locks;
          localOptions.speeds = options.speeds;

          $('.road-lock-level').each(function () {
            const roadId = $(this).data('road-id');
            const lockSetting = localOptions.locks.find((l) => l.id == roadId);
            if (lockSetting) $(this).val(lockSetting.lock);
          });

          $('.road-speed').each(function () {
            const roadId = $(this).data('road-id');
            const speedSetting = localOptions.speeds.find((s) => s.id == roadId);
            if (speedSetting) $(this).val(speedSetting.speed);
          });

          refreshPresetsList();

          if (WazeToastr?.Alerts) {
            WazeToastr.Alerts.success(`${scriptName}`, `Preset "${presetName}" loaded!`, false, false, 2000);
          } else {
            alert(`${scriptName} Preset "${presetName}" loaded!`);
          }
        } else {
          alert(`${scriptName} Failed to load preset "${presetName}".`);
        }
      });

      presetsCardObj.body.on('click', '.ezroadsmod-delete-preset-btn', function () {
        const presetName = $(this).data('preset-name');
        if (!confirm(`Are you sure you want to delete preset "${presetName}"?`)) return;

        if (deleteCustomPreset(presetName)) {
          refreshPresetsList();
          if (WazeToastr?.Alerts) {
            WazeToastr.Alerts.success(`${scriptName}`, `Preset "${presetName}" deleted!`, false, false, 2000);
          } else {
            alert(`${scriptName} Preset "${presetName}" deleted!`);
          }
        } else {
          alert(`${scriptName} Failed to delete preset "${presetName}".`);
        }
      });

      // Export / Import Card
      const exportImportCard = createCollapsibleCard('grp_export_import', 'Export / Import Config', null);
      exportImportCard.body.append(`
        <div class="wme-btn-row">
          <button id="ezroadsmod-export-btn" class="wme-btn wme-btn-secondary" type="button">Export Config</button>
          <button id="ezroadsmod-import-btn" class="wme-btn wme-btn-primary" type="button">Import Config</button>
        </div>
        <input id="ezroadsmod-import-input" class="wme-ez-input" type="text" placeholder="Paste exported JSON config here">
      `);
      panePresets.append(exportImportCard.card);

      exportImportCard.body.on('click', '#ezroadsmod-export-btn', function () {
        const options = getOptions();
        const presets = getCustomPresets();
        const exportData = {
          locks: options.locks,
          speeds: options.speeds,
          customPresets: presets,
        };
        const exportStr = JSON.stringify(exportData, null, 2);
        navigator.clipboard.writeText(exportStr).then(
          () => {
            if (WazeToastr?.Alerts) {
              WazeToastr.Alerts.success(`${scriptName}`, 'Lock/Speed config with all presets copied to clipboard!', false, false, 2000);
            } else {
              alert(`${scriptName} Lock/Speed config with all presets copied to clipboard!`);
            }
          },
          () => {
            alert(`${scriptName} Failed to copy config to clipboard.`);
          }
        );
      });

      exportImportCard.body.on('click', '#ezroadsmod-import-btn', function () {
        const importStr = exportImportCard.body.find('#ezroadsmod-import-input').val();
        if (!importStr) {
          alert(`[${scriptName}] Please paste a config string to import.`);
          return;
        }
        let importData;
        try {
          importData = JSON.parse(importStr);
        } catch (e) {
          alert(`[${scriptName}] Invalid config string!`);
          return;
        }
        if (importData.locks && importData.speeds) {
          const options = getOptions();
          options.locks = importData.locks;
          options.speeds = importData.speeds;
          saveOptions(options);
          localOptions.locks = importData.locks;
          localOptions.speeds = importData.speeds;

          if (importData.customPresets) {
            window.localStorage.setItem('WME_EZRoads_Mod_CustomPresets', JSON.stringify(importData.customPresets));
            refreshPresetsList();
          }

          $('.road-lock-level').each(function () {
            const roadId = $(this).data('road-id');
            const lockSetting = localOptions.locks.find((l) => l.id == roadId);
            if (lockSetting) $(this).val(lockSetting.lock);
          });
          $('.road-speed').each(function () {
            const roadId = $(this).data('road-id');
            const speedSetting = localOptions.speeds.find((s) => s.id == roadId);
            if (speedSetting) $(this).val(speedSetting.speed);
          });
          const presetsCount = importData.customPresets ? Object.keys(importData.customPresets).length : 0;
          const message = presetsCount > 0 ? `Config imported with ${presetsCount} preset(s)!` : 'Config imported and applied!';
          if (WazeToastr?.Alerts) {
            WazeToastr.Alerts.success(`${scriptName}`, message, false, false, 2000);
          } else {
            alert(`${scriptName} ${message}`);
          }
        } else {
          alert(`${scriptName} Config missing lock/speed data!`);
        }
      });

      // Danger Zone: Reset All Options
      const resetCard = $(`<div class="wme-card">
        <button class="wme-btn wme-btn-danger" type="button" id="ezroadsmod-reset-btn">Reset All Options</button>
      </div>`);
      resetCard.find('#ezroadsmod-reset-btn').on('click', function () {
        if (confirm('Are you sure you want to reset all options to default values? It will reload the webpage!')) {
          resetOptions();
        }
      });
      panePresets.append(resetCard);
    });
  };
  function scriptupdatemonitor() {
    if (WazeToastr?.Ready) {
      // Create and start the ScriptUpdateMonitor
      const updateMonitor = new WazeToastr.Alerts.ScriptUpdateMonitor(scriptName, scriptVersion, downloadUrl, GM_xmlhttpRequest);
      updateMonitor.start(2, true); // Check every 2 hours, check immediately

      // Show the update dialog for the current version
      WazeToastr.Interface.ShowScriptUpdate(scriptName, scriptVersion, updateMessage, downloadUrl, forumURL);
    } else {
      setTimeout(scriptupdatemonitor, 250);
    }
  }
  scriptupdatemonitor();
  console.log(`${scriptName} initialized.`);

  // Cached reference to Waze/Model/Graph/Actions/SetTurn, loaded via ensureWazeActionSetTurnLoaded()
  // in WME_EZRoads_Mod_init() (after wme-ready) and on demand if needed.
  let WazeActionSetTurn;

  /*
Changelog
<strong>Version 2.7.8.3 - 2026-12-20:</strong><br>
    - Added "Remember last surface type (Beta)" option (default off) in Workflow &amp; Edit Panel, gated strictly to <code>beta.waze.com</code> (hidden on production).<br>
    - Uses SDK event <code>wme-feature-editor-opened</code> (plus <code>wme-user-settings-changed</code> for compact/non-compact mode switches) to attach listeners to both compact surface chips and non-compact surface dropdown options.<br>
    - Auto-applies the remembered surface type via DOM on Quick Update Segment (button or shortcut), road-type chip clicks, and Auto-apply to new segments for all segment types except Walking Trail (5), Pedestrianised Area / Boardwalk (10), and Stairway (16), skipping the SDK <code>flagAttributes.unpaved</code> write when active so WME Beta cleanly replaces the previous surface.<br>
    - Added a theme-aware <code>Auto: &lt;Surface&gt;</code> label badge and dashed highlight + indicator dot on the remembered chip/option.<br>
<strong>Version 2.7.8.2 - 2026-12-06:</strong><br>
    - Redesigned the sidebar panel into a 3-tab layout (Roads / Options / Presets) with a crimson house header, keybind status strip, and 3px cyan accent bars.<br>
    - Consolidated all panel CSS into a single id-guarded stylesheet (#wme-ez-panel-styles) using verified WME CSS variables (--background_default, --surface_default, --content_p1/p2/p3, --primary, --hairline) for seamless Light &amp; Dark mode support; also themed the edit-panel lane buttons and node U-turn panel.<br>
    - Grouped options into 3 collapsible cards with keyboard-accessible headers, persisted tab &amp; collapsed states, and live (active/total) count badges synced with keyboard shortcut toggles.<br>
    - Fixed checkbox double-firing by binding change handlers directly on &lt;input type="checkbox"&gt; instead of click on parent wrappers.<br>
    - Fixed out-of-viewport U-turn error ("Couldn't find segment with id ...") by replacing redundant Turns.getTurnsThroughNode() calls with Turns.isTurnAllowed() and adding getNodeUturnsSafe() fallback for partial/edge nodes.<br>
    - Cleaned up remaining migratable legacy calls: removed $(document).on('bootstrap.wme', ...) and replaced wSeg.isOneWay() / wSeg.isTurnAllowed() with SDK Turns.canEditTurnsThroughNode() and Turns.isTurnAllowed().<br>
<strong>Version 2.7.8.0 - 2026-12-06:</strong><br>
    - Migrated to WME SDK async mode (getWmeSdk({ mode: 'async' })) across all SDK modules (DataModel, Editing, Map, Shortcuts, State, Sidebar) ahead of WME's Zustand async store transition.<br>
    - Fixed bootstrap ready-state check (State.isReady() method call + wme-ready callback reference) and fixed wme-data-model-objects-changed model name ('segments' instead of 'Segment').<br>
    - Motorbike-only restriction now applies to all selected segments (instead of only the first), preserves existing restriction timeFrames &amp; validates laneScope, deduplicates identical rules, and is awaited inside Quick Update.<br>
    - Added safeAutosave() and Editing.isEditingAllowed() / hasPermissions() guards across write paths so no-op updates or read-only states never throw unhandled InvalidStateError.<br>
    - Fixed geometry issue tooltip distance rounding operator precedence bug, fixed recreateSegmentIfNeeded empty-city fallback (no longer passes country ID as cityId), fixed HRCS max lock cap (5 = L6), and fixed Import Config fallback alert ReferenceError.<br>
    - Optimized viewport overlays &amp; HRCS lock traversal (single getAll() pass, native segment.length / segment.isDrivable, race-safe render generation guard, batched getMapPixelFromLonLat).<br>
<strong>Version 2.7.7.1 - 2026-10-09:</strong><br>
    - Removed the fixed 100/200/450ms delays from the Quick Update pipeline (handleUpdate) and replaced them with awaited, ordered phases. Those delays were introduced before the SDK supported grouped updateSegment writes, when the data model needed time to settle between edits. Verified against WME SDK beta v2.373 that Segments.updateSegment applies synchronously and accepts grouped parameters, so the timers were only ever buying a deterministic order - which awaiting the phases gives directly.<br>
    - New order is explicit: attribute copy -> road type/lock/speed/unpaved -> address -> segment name -> U-turn, all awaited per selected segment.<br>
    - Autosave now awaits Editing.save() (a Promise) instead of a 600ms timer, so the completion toast no longer races the save.<br>
    - Kept the delays that cover a real async gap (WME materialising a brand-new segment): the 300ms wait before enabling turns after a pedestrian<->routable recreation, and the 350ms auto-apply debounce.<br>
    - The auto-apply pass now awaits handleUpdate() and clears its suppression flags in a finally, instead of guessing with a 1500ms timeout.<br>
<strong>Version 2.7.7.0 - 2026-10-09:</strong><br>
    - Added an "Auto-apply to new segments" option (default off). When enabled, every newly created segment (drawn, split, roundabout, ...) is updated automatically using the currently active options - the same code path as the Quick Update Segment button. Detection uses the WME SDK data model "objects added" event (wme-data-model-objects-added, after trackDataModelEvents), with DataModel.isNew() confirming the object is a brand-new unsaved segment.<br>
    - The option can be toggled from the settings panel or via its own keyboard shortcut (configurable in WME Settings \u2192 Keyboard Shortcuts), consistent with the other feature toggles.<br>
    - Auto-applied updates never autosave. While an auto-apply pass runs, the script-wide "Autosave on Action" is suppressed, so the changes remain unsaved for you to review. Every other trigger (Quick Update button, keyboard shortcuts) still autosaves exactly as before.<br>
    - Re-entrancy is guarded two ways: the handler ignores its own writes (they fire objects-changed, not objects-added) and a suppression flag plus an already-applied id set prevent reprocessing the same segment.<br>
<strong>Version 2.7.6.6 - 2026-10-06:</strong><br>
    - Verified the 2.7.6.5 fix end to end: create a segment two-way with a U-turn allowed, change it to one-way, Save - it now succeeds. The cleanup log shows the leftover allowed U-turn being disallowed at each node, and nothing left to clean on the next pass.<br>
    - Removed the temporary [EZRoad][DIAG] logging that was used to pin down the timing, and dropped the now-redundant disallowOneWaySegmentUturns() call from inside the Quick Update chain. The event-driven reconciler (wme-after-edit, debounced 250ms) is the single path, so there is one place that decides when the cleanup runs instead of two that can disagree.<br>
    - No behaviour change beyond that: the cleanup is still disallow-only and still returns immediately for a two-way segment.<br>
<strong>Version 2.7.6.5 - 2026-10-06:</strong><br>
    - The one-way U-turn cleanup now runs on edit events (wme-after-edit), debounced 250ms, instead of a fixed 450ms delay inside the Quick Update chain. Why: the direction change is written by the road-type path, and the data model does not report isTwoWay=false until that change has actually landed. The delayed call therefore read the segment as "still two-way" and early-outed without cleaning anything - confirmed in console on beta v2.373 (at 450ms: isTwoWay=true; after the edit settled: isTwoWay=false). Edit events fire after the change is recorded, so the state is current when the cleanup runs.<br>
    - This is the real fix for the 2.7.6.4 change, which was correct in logic but wrong in timing. It also covers manual Save (not just Quick Update), because the cleanup no longer depends on the update chain running.<br>
    - The cleanup remains disallow-only: it can never enable a U-turn, and returns immediately for a two-way segment, so running it on every edit is safe.<br>
    - Temporary [EZRoad][DIAG] logging is still in place to confirm the fix, and will be removed once verified.<br>
<strong>Version 2.7.6.4 - 2026-10-06:</strong><br>
    - Fixed a save error that occurred when a segment was created two-way with a U-turn allowed, then changed to one-way. WME refuses to save an allowed U-turn on a one-way segment, so the leftover record made the save fail with an error.<br>
    - Added disallowOneWaySegmentUturns(): a cleanup-only reconciliation that runs on every Quick Update for each selected segment regardless of the Enable U-Turn option. If the segment is no longer two-way, any allowed U-turn on it is set back to DISALLOW before the save, so the invalid state can no longer reach WME. It only ever disallows - it can never enable a U-turn - so it is safe to run unconditionally.<br>
    - This closes a gap left by the 2.7.6.3 guard: that change stopped the script from *creating* a U-turn on a one-way segment, but a direction change performed outside the U-turn feature could still leave an *existing* allowed U-turn behind, which the guard alone did not clean up.<br>
<strong>Version 2.7.6.3 - 2026-10-06:</strong><br>
    - U-turn edits are now guarded against one-way segments. A U-turn only exists on a two-way segment (WME cannot allow a U-turn where there is no reverse direction), so a one-way U-turn record must never be flipped. All three mutation paths are covered: "Allow/Disallow All U-Turns at Node", the Toggle U-Turn A/B shortcuts, and the Enable U-Turn option in the bulk update. One-way U-turns are skipped rather than reported as errors, so a mixed node still processes its valid two-way U-turns; if nothing is actionable the action is a no-op with a count of what was skipped.<br>
    - Added isTwoWaySegmentForUturn(): one shared definition of "two-way" (SDK Segment.isTwoWay, falling back to the raw direction and defaulting to false on error) replaces the previously separate checks, including the raw isTwoWay check in switchSegmentUturn and the isOneWay() check in the bulk path.<br>
    - Kept the legacy WazeActionSetTurn path for U-turns, deliberately and with the reason recorded in the code. Verified on WME beta v2.373 that SDK DataModel.Turns.updateTurn throws "DataModelNotFoundError: turn with id: ... not found in data model" for every U-turn id returned by getTurnsThroughNode, and that Turns.getById cannot resolve those ids either - U-turns are node-synthesised, not stored turns, so the SDK turn model does not cover them. Normal turns still use the SDK (see enableAllTurnsForSegment); only U-turns need the legacy action. Re-test only if a future SDK changelog changes the turn model.<br>
<strong>Version 2.7.6.2 - 2026-09-27:</strong><br>
    - Bug fixes and performance improvements.<br>
<strong>Version 2.7.6.1 - 2026-09-26:</strong><br>
    - Shortcut registration now asks the shared "WME Key Codes" library (v1.1.0) for the ordered list of key spellings to try, instead of rebuilding that rule locally. Two copies of one rule is how they drift apart, and the drift is exactly what broke Ctrl+Up: the script asked the library to render a combo and WME to bind it, with nothing checking that those two agreed.<br>
    - If the loaded library is older than 1.1.0 (e.g. served from the @require cache) the script falls back to the saved spellings and warns, so name-only keys are visibly affected rather than silently dead.<br>
    - Removed the temporary diagnostics used to track this down (the Ctrl+Arrow keydown probe, the elevation saved-vs-stored dumps and the unassigned-key list). The one line stating when a saved key had to be registered under a different spelling is kept - it is the shortcut that would have found this bug immediately.<br>
<strong>Version 2.7.6.0 - 2026-09-26:</strong><br>
    - Fixed the Ctrl+Up / Ctrl+Down elevation shortcuts never firing. Root cause: createShortcut() stores the key string it is given and the shortcut is listed in WME Settings even when the string cannot be resolved into a real key, so "C+↑" was saved and displayed but bound nothing - isShortcutRegistered() and a read-back comparison both reported it as bound, while a keydown probe proved the key reached the page and was never consumed. WME resolves a plain character ("G"), modifier+character ("A+R"), and modifier+keyCode NUMBER ("C+32" = Ctrl+Space); it does not resolve key names or glyphs.<br>
    - Keys whose display form carries a key NAME (arrow keys, PageUp/PageDown, numpad keys with no character of their own) are now registered in the numeric form, derived from the saved raw value: "1,38" -> "C+38". Letter/digit combos keep their display form, which is what WME binds there.<br>
    - The winning spelling is logged when it is not the display form, so an unresolvable combo is visible instead of silent.<br>
    - Shortcuts that already appeared in WME Settings but did nothing need no re-assignment; the corrected form is registered on every page load.<br>
<strong>Version 2.7.5.1 - 2026-09-26:</strong><br>
    - The shortcut key tables are no longer maintained inside this script: they now come from the shared "WME Key Codes" library, which also knows the arrow keys, PageUp/PageDown, numpad, F13-F24, legacy "A+82" modifier+keyCode strings and combined modifiers such as "CS+R". Unknown keys are reported as null instead of silently becoming "no key".<br>
    - The exact value the SDK reports is now stored alongside the machine and display forms, so a shortcut survives a round trip through the WME settings unchanged.<br>
    - If a shortcut already appeared in WME Settings but did nothing, re-assign it once; the corrected value is stored from that point on.<br>
<strong>Version 2.7.5.0 - 2026-09-26:</strong><br>
    - Added "Increase Elevation" and "Decrease Elevation" keyboard shortcuts: steps the elevation level of the selected segment(s) by one level using the WME SDK (updateSegment elevationLevel).<br>
    - Levels are clamped to the editor's -9 to +9 range; segments already sitting on the requested limit are skipped without recording a no-op edit.<br>
    - The stored elevation is read back after the write so the toast reports the value WME actually applied (level 0 is shown as "Ground"), and partial results (locked/uneditable segments) are summarised in a single notification.<br>
    - The shortcuts honour the "Autosave on Action" option, consistent with the other action shortcuts.<br>
<strong>Version 2.7.4.2 - 2026-09-26:</strong><br>
    - Fixed Split Mode snapping: hover-to-split now finds segments that merely cross the viewport with both endpoints off-screen (previously only segments with a vertex inside the viewport were considered).<br>
    - The segment-length / geometry-issue / connection-validation overlays now use the same viewport test, so they also detect segments crossing the viewport.<br>
    - Internal cleanup: the viewport-overlap test and the splittable-segment guard are now shared helpers (less duplicated code, unchanged behaviour).<br>
<strong>Version 2.7.4.1 - 2026-09-02:</strong><br>
    - Motorbike-only restriction now uses the WME SDK natively (updateSegment restrictions) instead of fragile UI automation.<br>
    - The restriction is a BLOCKED default with a FREE exemption for motorcycles, so only motorcycles are allowed; applies to the whole segment, both directions, all day.<br>
    - Added an EDIT_PROPERTIES permission check before applying the restriction.<br>
    - Existing segment restrictions are preserved where the SDK can represent them.<br>
<strong>Version 2.7.3.4 - 2026-08-04:</strong><br>
    - New default lock levels per road type for fresh installs: Motorway L5, Ramp HRCS, Major Highway L4, Minor Highway L3, Primary Street L2, Street L1, Narrow Street L1, Offroad L1, Parking Road L1, Private Road L1, Ferry L1, Railway L3, Runway L3, Footpath L1, Pedestrianised Area L1, Stairway L1 (previously all L1). Existing saved settings are unaffected; Reset restores the new defaults<br>
<strong>Version 2.7.3.2 - 2026-08-01:</strong><br>
    - Workaround for a WME SDK bug: when a shortcut key is reassigned in WME Settings → Keyboard Shortcuts, WME moves the key off the previous shortcut but fails to clear its originalShortcut, so getAllShortcuts() keeps reporting the old key for the displaced shortcut (stale duplicate). This made shortcuts appear duplicated or revert after reload. The script now detects these stale duplicates, clears the displaced shortcut, and keeps the correct holder — verified to persist correctly across reloads.<br>
    - Note: the root cause is on the WME side (originalShortcut not cleared during conflict resolution); this is a script-side workaround until Waze fixes it upstream.<br>
<strong>Version 2.7.3.0 - 2026-08-01:</strong><br>
    - Fixed keyboard shortcut conflict handling: reassigning a key now moves it off the previous shortcut instead of silently clearing it (no more lost shortcut settings after reload)<br>
    - Conflicting saved shortcuts are preserved and a warning is shown instead of being nulled<br>
    - Minor bug fixes and stability improvements<br>`;
<strong>Version 2.7.2.2 - 2026-07-24:</strong><br>
    - starting with SDK v2.359, it is now moved towards grouping related parameters into single objects to streamline updates and reduce the number of individual actions recorded by the ActionManager <br>
    - Migrated legacy keyboard shortcuts to sdk<br>
    - Minor bug fixes and stability improvements<br>`;
<strong>Version 2.7.1.1 - 2026-07-23:</strong><br>
    - Migrated legacy keyboard shortcuts to sdk<br>`;
<strong>Version 2.7.0.7 - 2026-07-23:</strong><br>
    - Segment & Node Connection: Added validation for segment node connections and introduced a highlight layer for segments with connection issues.<br>
    - Lane Management: Added road width (0–8 lanes) buttons in the edit panel with a "Multiple" chip, hover tooltips, and a settings toggle. Fixed preview display before saving and resolved undo/redo support.<br>
    - SDK & Address Architecture: Reorganized address properties under a unified addressData object following WMESDK patterns, and migrated the Paved/Unpaved feature to full SDK support.<br>
    -Localization & Maintenance: Added support for localized road names, alongside general bug fixes and stability improvements.<br>`;
<strong>Version 2.7.0.6 - 2026-07-19:</strong><br>
    - Added: Validation of segment node connection<br>
    - Added: Highlight layer for segments with node connection issues<br>
    - Fixed: Other minor bug fixes and improvements<br>`
<strong>Version 2.7.0.4 - 2026-07-16:</strong><br>
    - Added: Validation of segment node connection<br>
    - Added: Highlight layer for segments with node connection issues<br>
    - Fixed: Paved/Unpaved feature is now using fully SDK<br>
    - Fixed: Other minor bug fixes and improvements<br>
<strong>Version 2.7.0.3 - 2026-07-16:</strong><br>
    - Added: Validation of segment node connection<br>
    - Fixed: Paved/Unpaved feature is now using fully SDK<br>
    - Fixed: Other minor bug fixes and improvements<br>
<strong>Version 2.6.9.8 - 2026-07-15:</strong><br>
    - Fixed: Lane update feature now displays added lanes properly before saving<br>
    - Fixed: Lane update feature now works properly with undo/redo<br>
    - Fixed: Other minor bug fixes and improvements<br>
<strong>Version 2.6.9.8 - 2026-07-13:</strong><br>
    - Added: Road Width (No of Lanes) buttons (0-8) in the edit panel with Multiple chip for mixed selection<br>
    - Settings checkbox to enable/disable lane count buttons<br>
    - Tooltip on hover for lane chips<br>
<strong>Version 2.6.9.7 - 2026-07-11:</strong><br>
    - Fix: All address properties (streetId, houseNumber, alternateStreetIds, and raw components) are now organized under a single addressData object, keeping the method signatures clean following wmesdk pattern<br>
    - Road names will now follow localized names if available<br>
<strong>Version 2.6.9.6 - 2026-07-11:</strong><br>
    - Fix: All address properties (streetId, houseNumber, alternateStreetIds, and raw components) are now organized under a single addressData object, keeping the method signatures clean following wmesdk pattern<br>
<strong>Version 2.6.9.5 - 2026-06-11:</strong><br>
    - Fix: Issue with the uturn failed to update when selected.<br>
    - Added: shortcut key option to enable U-turns for segment direction A or B and node.<br>
    - Added: counter and button UI to allow all U-turns at once for a node when selected.<br>
<strong>Version 2.6.9.4 - 2026-06-11:</strong><br>
    - Fix: Issue with the uturn failed to update when selected.<br>
    - Added: shortcut key option to enable U-turns for segment direction A or B and node.<br>
<strong>Version 2.6.9.3 - 2026-06-10:</strong><br>
    - Fix: Issue with the uturn failed to update when selected.<br>
<strong>Version 2.6.9.2 - 2026-06-01:</strong><br>
    - Fix: second split attempt without saving no longer throws "node null does not exist".<br>
    - Segments with null fromNodeId/toNodeId (newly split, unsaved) are now excluded from<br>
      the interactive split cache and the auto-split selection path.<br>
<strong>Version 2.6.9.0 - 2026-05-30:</strong><br>
    - Added Segment Split mode (Alt+7 shortcut).<br>
    - With segment(s) selected: auto-splits each at midpoint / geometry node.<br>
    - With nothing selected: activates interactive split mode — hover to preview, click to split, Esc to cancel.<br>
Version 2.6.8.6 - 2026-02-20:</strong><br>
    - Restored paved or unpaved function to DOM since SDK methods do not provide immediate feedback.<br>
Version 2.6.8.3 - 2026-02-20:</strong><br>
    - Added shortcuts support for toggling additional options.\n This is temporary fix using legacy method for saving keys between sessions.<br>
    - Migrated unpaved status handling to new SDK methods.<br>
    - Migrated copying of flag attributes to new SDK methods.<br>
    - Updated logic for copying connected segment name and city to use new SDK methods and added more robust handling for finding connected segments with valid city.<br>
    - Fixed found bug fixes.<br>
Version 2.6.8.1 - 2026-02-18
 - Fixed an issue with copying segment name from connected segment. It will prioritize copying from the connected segment Side A that has a valid city name when "Set city as none" is unchecked.
Version 2.6.7.9 - 2024-06-09
    - Fixed issue with converting the segment to pedestrian type and vice versa<br>
    - Added direct shortcut key to update motorcycle restriction (Alt+R) <br>
    - Improved alert message when motorbike restriction cannot be applied due to segment type
Version 2.6.7.8 - 2026-02-09
    - Added direct shortcut key to update motorcycle restriction (Alt+R)
    - Improved alert message when motorbike restriction cannot be applied due to segment type
Version 2.6.7.7 - 2026-02-09
- Added direct shortcut key to update motorcycle restriction (Alt+R) 
Version 2.6.7.6 - 2026-02-08
- Improved non-routable segment detection: now properly skips "enable uturn" for all non-routable segments (Ferry, Railway, Runway, Footpath, Pedestrianised Area, Stairway) by checking routingRoadType from WME SDK
- Added restriction to allow only Motorbikes for both one way and two way segments (originally via UI automation; now via the WME SDK).
Version 2.6.7.3 - 2026-01-28
    - Fixed an issue with copying city names or segment names
2.6.7.2 - 2026-01-23
    - Fixed an issue where "Enable Uturn" was disabling existing U-turns.
2.6.7.1 - 2026-01-23:
    - Added checkbox for enabling U-turns.<br>
When checked, it will add U-turns to the selected road segments' both sides<br> and when pressed again, it will remove U-turns from both sides.
    (thanks to Tahshee for the suggestion).
2.6.6 - 2026-01-09
- Roundabouts (segments with junctionId) are now excluded from geometry issue detection and fixing.
- Added user-configurable threshold distance input field for geometry checks:
  - Range: 0.1 to 10 meters
  - Step: 0.1 meter increments
  - Default: 2 meters
- Users can now customize the distance threshold for detecting geometry nodes too close to segment endpoints.
- Fixed geometry issue marker (pin icon) positioning to prevent cropping when using higher threshold values.
- Consolidated duplicate geometry threshold constants into single configurable option.
- Improved settings UI with threshold input field directly below the "Check Geometry issues" checkbox.
- Threshold changes immediately refresh the map display when geometry checking is enabled.
- Fixed issue where auto setting up segment city from connected segments could fail in some cases.
2.6.5 - 2026-01-07
- Enhanced geometry fix icon: Bug icon changes color to red when geometry issues are detected, blue when no issues found.
- Improved geometry fix confirmation messages to show total count of geometry node issues.
- Fixed geometry fix success message to accurately report both segment count and geometry node count.
- Better visual feedback for geometry quality checking status.
2.6.4 - 2026-01-07
- Fixed checkbox mutual exclusion logic for display features.
- "Show Segment Length ≤20m" and "Check Geometry issues near node" checkboxes now work independently from the "Copy Connected Segment Attribute" option.
- These display options can now be enabled/disabled without affecting or being affected by the Copy Connected Segment Attribute feature.
- Improved user interface behavior and option interactions.
2.6.3 - 2026-01-07
- Added "Show Segment Length ≤20m" feature: Displays segment length in an orange circle overlay for segments 20 meters or shorter.
- Added "Check Geometry issues near node" feature: Detects intermediate geometry nodes that are too close (within 2m) to segment start/end nodes.
- Geometry issues are marked with pin (📍) icons on the map.
- Added one-click geometry fix button (bug icon) in the navigation bar to automatically fix all visible geometry issues (requires L3+ rank).
- Added notification badge showing count of geometry issues in the current view.
- Integrated Turf.js library for accurate geometry calculations and distance measurements.
- New settings toggles for both segment length display and geometry quality checking.
- Optimized performance with efficient map viewport tracking and label caching.
- Fixed various minor bugs and improved code stability.
2.6.2 - 2026-01-05
- Fixed auto city detection when "Set city as none" is unchecked. The script now properly checks connected segments for valid cities instead of defaulting to "None" when the displayed city is empty or unavailable.
2.6.1 - 2025-12-29
- Enhanced "Copy Connected Segment Attribute" feature:
  - Now copies all segment attributes including:
    - Direction (one-way A→B, B→A, or two-way)
    - Forward and reverse speed limits
    - Road type
    - Lock rank
    - Elevation level
    - Primary and alternate street names
    - Unpaved status
2.6.0.0 - 2025-12-28
- Added "Current" preset indicator: Shows which preset is currently loaded with a green badge.
- Current indicator disappears when settings are modified, reappears when saved back to the same preset.
- Fixed speed limit removal: Setting speed to 0 or -1 now properly removes speed limits (uses null instead of undefined).
- Improved speed limit update logic with better comparison handling.
- Preset list automatically refreshes when lock levels or speed values are modified.
2.5.9.8 - 2025-12-27
- Temporarily fix for alerts infos not showing issue.
2.5.9.7 - 2025-12-24
- Added custom preset system for saving and loading lock/speed configurations with custom names.
- Users can now save unlimited presets (e.g., "Custom 1", "Highway Settings", "City Streets").
- Load any saved preset with one click to quickly apply lock/speed settings.
- Delete unwanted presets with confirmation.
- Improved UI: Compact design with better spacing and dark mode support.
- Export/Import buttons reorganized into a cleaner layout.
- Preset items use semi-transparent backgrounds for better theme compatibility.
2.5.9.6 - 2025-08-05
- Bug fix: Enhanced "Copy Connected Segment Attribute" logic.
2.5.9.5 - 2025-07-31
- Minor bug fixes.
2.5.9.3 - 2025-07-04
- Updated logic for speed limit. Now it will not update speed limit set to 0 or -1.
2.5.9.2 - 2025-07-03-01
- improved logic for copy first connected segment name and/or city.
- Able to work with road type button in compact mode.
<b>2.5.9 - 2025-06-23</b><br>
- Added a confirmation popup before changing between Street and Footpath/Pedestrianised Area/Stairway types.<br>
- If you cancel, the segment will not be changed.<br>
- Prevents accidental deletion and recreation of special segment types.<br>
- Segment name copying now works for both one-way and two-way segments when converting to pedestrian types.<br>
- When "Copy connected Segment Name" is on, the script copies the name from the connected segment before conversion and applies it after.<br>
- Improved reliability for segment recreation and name copying.<br>
- Includes all previous improvements and bug fixes.<br>
2.5.8 - 2025-06-21</b><br>
- When "Set Street Name to None" is checked, the primary street is set to none and all alternate street names are removed.<br>
- When "Set city as none" is checked, all primary and alternate city names are set to none (empty city).<br>
- "Set street to none" now only handles the street name.<br>
- Added option for setting city to none.<br>
- Lock and speed settings can be exported or imported.<br>
- In case of shortcut key conflict, the shortcut key becomes null.<br>
- Default shortcut key is now "G".<br>
- Minor code cleanup.<br>
- Other behaviors remain unchanged.<br>
2.5.7.4 - 2025-06-15
        - Set street to none only handles street name now.
	   
        - Added option for setting up city to none.
        - The lock and speed setting can be exported or imported.
        - Incase of the shortcutkey conflict, the shortcut key becomes null.
        - Default shortcut key is now "G".
        - Minor code cleanup.
2.5.7 - 2025-06-13
        - Fixed: Autosave now works when "Copy Connected Segment Attribute" is enabled.
        - When both "Autosave on Action" and "Copy Connected Segment Attribute" are checked, pressing the quick update button or shortcut will copy attributes and then autosave.
        - All other options continue to function as before.
2.5.6 - 2025-06-08.02
        - minor bugfixes and UI improvements.
2.5.5 - 2025-06-08.01
        - Improved mutual exclusion logic for "Copy Connected Segment Attribute" and other checkboxes (except Autosave):
            - Checking "Copy Connected Segment Attribute" now unchecks all other options (except Autosave), but does not disable them.
            - Checking any other option (except Autosave) will uncheck "Copy Connected Segment Attribute".
        - Added tooltips for all checkbox options.
        - Fixed radio button selection logic for road types when using keyboard shortcuts.
        - Minor bugfixes and UI improvements.
2.5.5 - 2025-06-08.01
        - Minor bugfixes
2.5.4 - 2025-06-07.01
		    - Road Types can be selected using keyboard shortcuts.
        - Fully migrated to WME SDK.

2.5.3 - 2025-05-31
        - Improved shortcut keybind logic and UI.
        - The unpaved attribute is now copied in Non-compact mode.
        - Minor bug fixes.
2.5.2 - 2025-05-31
        - Improved shortcut keybind logic and UI.
        - Prevented double alerts and unnecessary alerts when keybind is empty.
        - Minor bug fixes.
2.5.1 - 2025-05-30
        - Added "Copy Connected Segment Attribute" option.
        - When enabled, all other options (except Autosave) are automatically unchecked.
        - Copies all major attributes from a connected segment: speed limit, primary name, alias name, city, paved/unpaved status, and lock level.
        - Ensures mutually exclusive logic for this option in the UI.

2.5.0 - 2025-05-29
        - Improved reliability of the unpaved toggle by adding a 500ms delay and fallback logic for both compact and non-compact UI modes.
        - Now ensures paved/unpaved status is always set correctly, regardless of UI mode.
        - Enhanced update logic: skips redundant updates for road type, lock, and speed if already set.
        - Improved city name and segment name copying logic, with more robust alerts and feedback.
        - UI improvements: disables lock/speed controls when their options are off; mutually exclusive logic for "Set Street To None" and "Copy connected Segment Name".
        - Improved logging for easier debugging and tracking.
        - Bug fixes and code cleanup for better reliability and maintainability.
2.4.9 - 2025-05-22
        - Improved reliability of unpaved toggle (500ms delay).
        - Minor bug fixes and code cleanup 
2.4.8 - 2025-05-21
        - Now pave/unpave works better. When unchecked, the segment will be paved!
2.4.7 - 2025-05-21
       Added support for copying alternative segment name from connected segment
       Thanks to -
        - MapOmatic, without him this would not be possible.
2.4.6 - 2025-05-20
       Added support for copying segment name from connected segment
       Limitation -
        - Currently Alt names wont be copied.
2.4.5 - 2025-05-11
       Added Support for HRCS
       Fixed -
        - Various other bugs        
		
*/
})();
