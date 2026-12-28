import { feLocalize, feFormat, feLocalizeHTML } from "./fe-i18n.js";
// Unified settings window and initialization. Static data lives separately to avoid cycles.
import { S, CP, FE_FONT_SETTING_KEYS, FE_MENU_DEFAULTS, FE_MENU_RANGES, CHOICES, FE_RELOAD_REQUIRED_KEYS } from "./fe-settings-data.js";
import { MODULE_ID, feIsDx3rdSystemId, feIsDx3rdFvttSystemId, feIsLancerSystemId } from "./fe-constants.js";
import { feSetting, feCaptureWorldSettings } from "./fe-gm-priority.js";
import { feValuesEqual } from "./fe-util.js";
import { feDamageLabelConflict } from "./fe-damage-types.js";
import { feRegisterModuleFolderFonts, feQueryLocalFonts, feLocalFontsSupported } from "./fe-user-font.js";
import { feListCorePriorityKeys } from "./fe-core-priority.js";

export * from "./fe-settings-data.js";

const FE_SETTINGS_SERVICES = {
  MODULE_ID, feIsDx3rdSystemId, feIsDx3rdFvttSystemId, feIsLancerSystemId, feSetting, feCaptureWorldSettings,
  feRegisterModuleFolderFonts, feQueryLocalFonts, feLocalFontsSupported, feListCorePriorityKeys,
};

// Settings window is constructed only at init; importing defaults requires no Foundry globals.
// Optional service injection allows isolated testing; normal init uses direct imports.
function feRegisterSettingsMenu({
  MODULE_ID,
  feIsDx3rdSystemId,
  feIsDx3rdFvttSystemId = () => false,
  feIsLancerSystemId = () => false,
  feSetting,
  feCaptureWorldSettings,
  feRegisterModuleFolderFonts,
  feQueryLocalFonts,
  feLocalFontsSupported,
  feListCorePriorityKeys,
} = FE_SETTINGS_SERVICES) {
  const ALL_DEFAULTS = FE_MENU_DEFAULTS;
  // ── Helpers ──

  function feRead(key) {
    try { return feSetting(key) ?? ALL_DEFAULTS[key]; } catch { return ALL_DEFAULTS[key]; }
  }

  function feIsChatPortraitModuleActive() {
    try { return !!game?.modules?.get?.("chat-portrait")?.active; } catch { return false; }
  }

  function feIsDx3rdSystem() {
    try { return feIsDx3rdSystemId(game?.system?.id); } catch { return false; }
  }

  // dx3rd-fvtt is a separate system (see fe-constants.js), opted into the status
  // panel and the retro DX3rd chat skin individually — so it also gets the two
  // settings blocks those features read, without joining the family gate.
  function feIsDx3rdFvttSystem() {
    try { return feIsDx3rdFvttSystemId(game?.system?.id); } catch { return false; }
  }

  function feIsDnd5eSystem() {
    try { return game?.system?.id === "dnd5e"; } catch { return false; }
  }

  function feIsLancerSystem() {
    try { return feIsLancerSystemId(game?.system?.id); } catch { return false; }
  }

  const FE_SM_TAB_STORE = `${MODULE_ID}:settings-menu:active-tab`;

  // ── Settings dialog (ApplicationV2) ──

  const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;

  class FemaleEditionSettingsMenu extends HandlebarsApplicationMixin(ApplicationV2) {
    #initialFields = {};
    #saving = false;

    #readForm(form, options) {
      const FDE = foundry.applications.ux?.FormDataExtended ?? FormDataExtended;
      return foundry.utils.expandObject(new FDE(form, options).object);
    }

    static DEFAULT_OPTIONS = {
      id: "fe-settings-menu",
      classes: ["fe-settings-menu"],
      window: {
        title: feLocalize("FE.Settings.Title"),
        icon: "fas fa-sliders-h",
        resizable: true,
      },
      position: { width: 740, height: "auto" },
      actions: {
        feSave: FemaleEditionSettingsMenu.#onSaveAction,
        feResetDefaults: FemaleEditionSettingsMenu.#onResetDefaults,
      },
    };

    static PARTS = {
      body: { template: `modules/${MODULE_ID}/templates/fe-settings-menu.hbs` },
    };

    async _prepareContext(options = {}) {
      const context = await super._prepareContext(options);
      const values = {
        // Base toggles
        [S.PRUNE_ENABLED]:       feRead(S.PRUNE_ENABLED),
        [S.PRUNE_MAX_MESSAGES]:  feRead(S.PRUNE_MAX_MESSAGES),
        [S.TYPING_ENABLED]:          feRead(S.TYPING_ENABLED),
        [S.TYPING_SHOW_TO_PLAYERS]:  feRead(S.TYPING_SHOW_TO_PLAYERS),
        [S.UI_ENABLE_FONTS]:   feRead(S.UI_ENABLE_FONTS),
        [S.UI_HIDE_PORTRAITS]: feRead(S.UI_HIDE_PORTRAITS),
        [S.UI_STRIP_TEXTURES]: feRead(S.UI_STRIP_TEXTURES),
        [S.CHAT_CARD_ICON_CROP]: feRead(S.CHAT_CARD_ICON_CROP),
        [S.SC_COLLAPSE_ENABLED]: feRead(S.SC_COLLAPSE_ENABLED),
        [S.CORE_UI_TOKEN_PREVIEW]: feRead(S.CORE_UI_TOKEN_PREVIEW),
        [S.CORE_UI_FILEPICKER_ENHANCEMENTS]: feRead(S.CORE_UI_FILEPICKER_ENHANCEMENTS),
        [S.CORE_UI_FILEPICKER_UPLOAD_CURRENT]: feRead(S.CORE_UI_FILEPICKER_UPLOAD_CURRENT),
        [S.CORE_UI_FILEPICKER_UPLOAD_LOCATION]: feRead(S.CORE_UI_FILEPICKER_UPLOAD_LOCATION),
        [S.CORE_UI_SCENE_CONFIG_TABS]: feRead(S.CORE_UI_SCENE_CONFIG_TABS),
        [S.ANTIMAGIC_FIELD]: feRead(S.ANTIMAGIC_FIELD),
        [S.DND5E_ITEM_RARITY_SELECT]: feRead(S.DND5E_ITEM_RARITY_SELECT),
        [S.DND5E_ITEM_SHEET_FLAT]: feRead(S.DND5E_ITEM_SHEET_FLAT),
        [S.LANCER_CHAT_HEADER_USER_COLOR]: feRead(S.LANCER_CHAT_HEADER_USER_COLOR),
        [S.TOKEN_CONFIG_TWO_COLUMN]: feRead(S.TOKEN_CONFIG_TWO_COLUMN),
        [S.TOKEN_SYNC_NAME]: feRead(S.TOKEN_SYNC_NAME),
        [S.TOKEN_SYNC_PLACED_NAME]: feRead(S.TOKEN_SYNC_PLACED_NAME),

        // Merge
        [S.MERGE_ENABLED]:               feRead(S.MERGE_ENABLED),
        [S.MERGE_ONLY_TEXT]:             feRead(S.MERGE_ONLY_TEXT),
        [S.MERGE_INCLUDE_ROLL_MESSAGES]: feRead(S.MERGE_INCLUDE_ROLL_MESSAGES),
        [S.MERGE_INCLUDE_CHAT_CARDS]:    feRead(S.MERGE_INCLUDE_CHAT_CARDS),
        [S.MERGE_DIVIDER]:               feRead(S.MERGE_DIVIDER),
        [S.MERGE_GROUP_SPACING]:         feRead(S.MERGE_GROUP_SPACING),
        [S.MERGE_MODE]:                  feRead(S.MERGE_MODE),
        [S.MERGE_FOLLOW_HEADER_STYLE]:   feRead(S.MERGE_FOLLOW_HEADER_STYLE),
        [S.MERGE_SPEAKER_BASIS]:         feRead(S.MERGE_SPEAKER_BASIS),

        // Export
        [S.EXPORT_ENABLED]:               feRead(S.EXPORT_ENABLED),
        [S.EXPORT_AUTO_PRINT]:            feRead(S.EXPORT_AUTO_PRINT),
        [S.EXPORT_OPTIMIZE]:              feRead(S.EXPORT_OPTIMIZE),
        [S.EXPORT_EMBED_FONTS]:           feRead(S.EXPORT_EMBED_FONTS),
        [S.EXPORT_EMBED_IMAGES]:          feRead(S.EXPORT_EMBED_IMAGES),
        [S.EXPORT_EXCLUDE_WHISPERS]:      feRead(S.EXPORT_EXCLUDE_WHISPERS),
        [S.EXPORT_PRINT_IMAGE_MODE]:      feRead(S.EXPORT_PRINT_IMAGE_MODE),

        // Fonts
        [S.GM_FONT_SETTINGS]:         feRead(S.GM_FONT_SETTINGS)?.enabled === true,
        [S.CHAT_FONT_CHOICE]:         feRead(S.CHAT_FONT_CHOICE),
        [S.UI_USE_GEURIMILGI]:        feRead(S.UI_USE_GEURIMILGI),
        [S.UI_USE_USER_FONT]:         feRead(S.UI_USE_USER_FONT),
        [S.USER_FONT_FAMILY]:         feRead(S.USER_FONT_FAMILY),
        [S.CANVAS_TEXT_FONT]:         feRead(S.CANVAS_TEXT_FONT),
        [S.CANVAS_DRAWING_FONT]:      feRead(S.CANVAS_DRAWING_FONT),

        // Style vars
        [S.STYLE_CHAT_MESSAGE_SPACING]: feRead(S.STYLE_CHAT_MESSAGE_SPACING),
        [S.STYLE_HEADER_CONTENT_GAP]:   feRead(S.STYLE_HEADER_CONTENT_GAP),
        [S.MERGE_INNER_GAP]:            feRead(S.MERGE_INNER_GAP),
        [S.STYLE_BG_SATURATION]:        feRead(S.STYLE_BG_SATURATION),
        [S.STYLE_PAPER_OVERLAY_ENABLED]: feRead(S.STYLE_PAPER_OVERLAY_ENABLED),
        [S.STYLE_ACTOR_NAME_SIZE]:      feRead(S.STYLE_ACTOR_NAME_SIZE),
        [S.STYLE_PLAYER_NAME_SIZE]:     feRead(S.STYLE_PLAYER_NAME_SIZE),
        [S.STYLE_MESSAGE_TEXT_SIZE]:    feRead(S.STYLE_MESSAGE_TEXT_SIZE),
        [S.STYLE_CHATCARD_TEXT_SIZE]:   feRead(S.STYLE_CHATCARD_TEXT_SIZE),

        // User-color tint
        [S.USE_USER_COLOR_BG]:  feRead(S.USE_USER_COLOR_BG),
        [S.USER_COLOR_BG_BASE]: feRead(S.USER_COLOR_BG_BASE),
        [S.USER_COLOR_BG_CUSTOM]: feRead(S.USER_COLOR_BG_CUSTOM),
        [S.USER_COLOR_ALPHA]:   feRead(S.USER_COLOR_ALPHA),
        [S.SYSTEM_MSG_COLOR]:   feRead(S.SYSTEM_MSG_COLOR),
        [S.SYSTEM_MSG_ALPHA]:   feRead(S.SYSTEM_MSG_ALPHA),
        [S.SYSTEM_MSG_BG_ENABLED]: feRead(S.SYSTEM_MSG_BG_ENABLED),
        [S.SYSTEM_MSG_BG_BASE]: feRead(S.SYSTEM_MSG_BG_BASE),
        [S.SYSTEM_MSG_BG_COLOR]: feRead(S.SYSTEM_MSG_BG_COLOR),
        [S.FORCE_NORMAL_MSG_COLOR]: feRead(S.FORCE_NORMAL_MSG_COLOR),
        [S.CHAT_GROUP_OUTLINE]: feRead(S.CHAT_GROUP_OUTLINE),
        [S.MSG_BORDER_USER_COLOR]: feRead(S.MSG_BORDER_USER_COLOR),
        [S.ACCENT_TEXT_OVERRIDE]: feRead(S.ACCENT_TEXT_OVERRIDE),

        // Markdown / Edit
        [S.MARKDOWN_ENABLED]: feRead(S.MARKDOWN_ENABLED),
        [S.CHAT_PASTE_PLAIN_TEXT]: feRead(S.CHAT_PASTE_PLAIN_TEXT),
        [S.EDIT_ENABLED]:     feRead(S.EDIT_ENABLED),

        // GM priority
        [S.GM_PRIORITY_ENABLED]: feRead(S.GM_PRIORITY_ENABLED),
        [S.GM_SPEAK_AS_SELF]:    feRead(S.GM_SPEAK_AS_SELF),
        [S.CORE_PRIORITY_ENABLED]: feRead(S.CORE_PRIORITY_ENABLED),

        // DND5e injection
        injectCustomConditions:  feRead("injectCustomConditions"),
        condMatingName: feRead("condMatingName"),
        injectCustomDamageTypes: feRead("injectCustomDamageTypes"),
        dmgCustom1: feRead("dmgCustom1"), dmgCustom2: feRead("dmgCustom2"),
        dmgCustom3: feRead("dmgCustom3"), dmgCustom4: feRead("dmgCustom4"),
        dmgCustom5: feRead("dmgCustom5"), dmgCustom6: feRead("dmgCustom6"),
        dmgCustom7: feRead("dmgCustom7"), dmgCustom8: feRead("dmgCustom8"),

        // Chat images (standalone module — migrated to unified menu)
        chatImagesEnabled:        feRead("chatImagesEnabled"),
        chatImagesShowButton:     feRead("chatImagesShowButton"),
        chatImagesUploadLocation: feRead("chatImagesUploadLocation"),
        chatImagesMaxUploadMB:    feRead("chatImagesMaxUploadMB"),

        // Conflict guard (world/GM)
        ceConflictGuardMode: feRead("ceConflictGuardMode"),

        // Image Hover (standalone — migrated)
        ihPermission:   feRead("ihPermission"),
        ihArtType:      feRead("ihArtType"),
        ihEnabled:      feRead("ihEnabled"),
        ihPosition:     feRead("ihPosition"),
        ihSize:         feRead("ihSize"),
        ihSizeWide:     feRead("ihSizeWide"),
        ihDelay:        feRead("ihDelay"),
        ihMaxUpscale:   feRead("ihMaxUpscale"),

        // Narrator (standalone — migrated; all world/GM)
        narratorEnabled:      feRead("narratorEnabled"),
        narratorDurationMult: feRead("narratorDurationMult"),
        narratorShowCopyButton: feRead("narratorShowCopyButton"),
        narratorPermNarrate:  feRead("narratorPermNarrate"),
        narratorPermDescribe: feRead("narratorPermDescribe"),
        narratorPermAs:       feRead("narratorPermAs"),

        // Theatre / Stage (standalone — migrated)
        stageEnabled:        feRead("stageEnabled"),
        stageExcludeSystemMessages: feRead("stageExcludeSystemMessages"),
        stageNameUserColor: feRead("stageNameUserColor"),
        stageRecallIncludeNonActor: feRead("stageRecallIncludeNonActor"),
        stageAutoDecay:      feRead("stageAutoDecay"),
        stageDecayTime:      feRead("stageDecayTime"),
        stagePortraitLayout: feRead("stagePortraitLayout"),
        stagePortraitHeight: feRead("stagePortraitHeight"),
        stagePortraitWidth: feRead("stagePortraitWidth"),
        stageInsetBoxWidth: feRead("stageInsetBoxWidth"),
        stageInsetBoxHeight: feRead("stageInsetBoxHeight"),
        stageInsetBoxBottom: feRead("stageInsetBoxBottom"),
        stageInsetBoxLeft: feRead("stageInsetBoxLeft"),
        stageInsetTextSize: feRead("stageInsetTextSize"),
        stageBoxWidth:       feRead("stageBoxWidth"),
        stageBoxHeight:      feRead("stageBoxHeight"),
        stageBoxBottom:      feRead("stageBoxBottom"),
        stageBoxLeft:        feRead("stageBoxLeft"),
        stageTextSize:       feRead("stageTextSize"),

        // Screen Panel (standalone — migrated; world/GM, requiresReload)
        [S.SCREEN_PANEL_ENABLED]: feRead(S.SCREEN_PANEL_ENABLED),
        // Screen Panel grid-snap (client-scoped; GM-priority-forced unless excluded)
        [S.SCREEN_PANEL_GRID_SNAP]: feRead(S.SCREEN_PANEL_GRID_SNAP),
        // Attribute name helper (client-scoped; GM-priority-forced unless excluded)
        [S.ATTR_PATH_HELPER]: feRead(S.ATTR_PATH_HELPER),
        [S.ATTR_PATH_HELPER_SOURCE]: feRead(S.ATTR_PATH_HELPER_SOURCE),

        // Combat Tracker (world/GM: enabled + hide-defeated; client: the rest)
        [S.COMBAT_TRACKER_ENABLED]:         feRead(S.COMBAT_TRACKER_ENABLED),
        [S.COMBAT_TRACKER_HIDE_DEFEATED]:   feRead(S.COMBAT_TRACKER_HIDE_DEFEATED),
        [S.COMBAT_TRACKER_PORTRAIT_SIZE]:   feRead(S.COMBAT_TRACKER_PORTRAIT_SIZE),
        [S.COMBAT_TRACKER_ASPECT]:          feRead(S.COMBAT_TRACKER_ASPECT),
        [S.COMBAT_TRACKER_ROUNDNESS]:       feRead(S.COMBAT_TRACKER_ROUNDNESS),
        [S.COMBAT_TRACKER_ALIGNMENT]:       feRead(S.COMBAT_TRACKER_ALIGNMENT),
        [S.COMBAT_TRACKER_CENTER_TURN]:     feRead(S.COMBAT_TRACKER_CENTER_TURN),
        [S.COMBAT_TRACKER_PORTRAIT_IMAGE]:  feRead(S.COMBAT_TRACKER_PORTRAIT_IMAGE),
        [S.COMBAT_TRACKER_SHOW_INITIATIVE]: feRead(S.COMBAT_TRACKER_SHOW_INITIATIVE),
        [S.COMBAT_TRACKER_SHOW_DISPOSITION]:feRead(S.COMBAT_TRACKER_SHOW_DISPOSITION),
        [S.COMBAT_TRACKER_SHOW_HP]:         feRead(S.COMBAT_TRACKER_SHOW_HP),
        [S.COMBAT_TRACKER_DYNAMIC_PORTRAIT]: feRead(S.COMBAT_TRACKER_DYNAMIC_PORTRAIT),
        [S.COMBAT_TRACKER_DYNAMIC_PORTRAIT_LAYOUT]: feRead(S.COMBAT_TRACKER_DYNAMIC_PORTRAIT_LAYOUT),
        [S.COMBAT_TRACKER_REVEAL_PC_HP]: feRead(S.COMBAT_TRACKER_REVEAL_PC_HP),
        [S.COMBAT_TRACKER_HIDDEN_PARTIAL]: feRead(S.COMBAT_TRACKER_HIDDEN_PARTIAL),
        [S.COMBAT_TRACKER_DBP_HP_STYLE]: feRead(S.COMBAT_TRACKER_DBP_HP_STYLE),
        [S.COMBAT_TRACKER_DBP_SPIN_SEC]: feRead(S.COMBAT_TRACKER_DBP_SPIN_SEC),
        [S.COMBAT_TRACKER_DBP_SPIN_JITTER_SEC]: feRead(S.COMBAT_TRACKER_DBP_SPIN_JITTER_SEC),

        // Turn notice (world/GM: all but the portrait size, which is client)
        [S.TURN_NOTICE_ENABLED]:     feRead(S.TURN_NOTICE_ENABLED),
        [S.TURN_NOTICE_IMAGE]:       feRead(S.TURN_NOTICE_IMAGE),
        [S.TURN_NOTICE_SHOW_NEXT]:   feRead(S.TURN_NOTICE_SHOW_NEXT),
        [S.TURN_NOTICE_HIDDEN_HINT]: feRead(S.TURN_NOTICE_HIDDEN_HINT),
        [S.TURN_NOTICE_SIZE]:        feRead(S.TURN_NOTICE_SIZE),

        // Music (player audio upload — world/GM)
        [S.MUSIC_ENABLED]:         feRead(S.MUSIC_ENABLED),
        [S.MUSIC_PLAYLIST_NAME]:   feRead(S.MUSIC_PLAYLIST_NAME),
        [S.MUSIC_UPLOAD_ROOT]:     feRead(S.MUSIC_UPLOAD_ROOT),
        [S.MUSIC_MAX_MB]:          feRead(S.MUSIC_MAX_MB),

        // Token selection glow
        [S.TOKEN_GLOW_ENABLED]:   feRead(S.TOKEN_GLOW_ENABLED),
        [S.TOKEN_GLOW_HOVER]:     feRead(S.TOKEN_GLOW_HOVER),
        [S.TOKEN_GLOW_STRENGTH]:  feRead(S.TOKEN_GLOW_STRENGTH),
        [S.TOKEN_GLOW_TARGET]:    feRead(S.TOKEN_GLOW_TARGET),
        [S.TOKEN_GLOW_SIGHTLINE]: feRead(S.TOKEN_GLOW_SIGHTLINE),

        // Animated tile textures (gif/webp/apng)
        [S.ANIMATED_TILE_ENABLED]: feRead(S.ANIMATED_TILE_ENABLED),

        // Retro theme (general — all systems)
        [S.UI_RETRO_THEME]:           feRead(S.UI_RETRO_THEME),

        // DX3rd
        [S.DX3RD_CARD_BORDER_ALPHA]:  feRead(S.DX3RD_CARD_BORDER_ALPHA),
        // Status UI (dx3rd + dnd5e)
        [S.DX3RD_RUI_ENABLED]:        feRead(S.DX3RD_RUI_ENABLED),
        [S.DX3RD_RUI_VISIBLE]:        feRead(S.DX3RD_RUI_VISIBLE),
        [S.DX3RD_RUI_YIELD_TO_TRACKER]: feRead(S.DX3RD_RUI_YIELD_TO_TRACKER),
        [S.DX3RD_RUI_PORTRAIT_WIDTH]: feRead(S.DX3RD_RUI_PORTRAIT_WIDTH),
        [S.DX3RD_RUI_PANEL_WIDTH]:    feRead(S.DX3RD_RUI_PANEL_WIDTH),
        [S.DX3RD_RUI_CARD_HEIGHT]:    feRead(S.DX3RD_RUI_CARD_HEIGHT),

        // Chat portrait
        [CP.ENABLED]:        feRead(CP.ENABLED),
        [CP.HIDE_WRAP]:      feRead(CP.HIDE_WRAP),
        [CP.USE_TOKEN]:      feRead(CP.USE_TOKEN),
        [CP.SIZE]:           feRead(CP.SIZE),
        [CP.CARD_ICON_SIZE]: feRead(CP.CARD_ICON_SIZE),
        [CP.SHAPE]:          feRead(CP.SHAPE),
        [CP.BORDER_MODE]:    feRead(CP.BORDER_MODE),
        [CP.BORDER_WIDTH]:   feRead(CP.BORDER_WIDTH),
        [CP.BORDER_COLOR]:   feRead(CP.BORDER_COLOR),
        [CP.NAME_ALIGN]:     feRead(CP.NAME_ALIGN),
        [CP.SHOW_IC]:        feRead(CP.SHOW_IC),
        [CP.SHOW_OOC]:       feRead(CP.SHOW_OOC),
        [CP.SHOW_EMOTE]:     feRead(CP.SHOW_EMOTE),
        [CP.SHOW_WHISPER]:   feRead(CP.SHOW_WHISPER),
        [CP.SHOW_ROLL]:      feRead(CP.SHOW_ROLL),
        [CP.SHOW_OTHER]:     feRead(CP.SHOW_OTHER),
      };

      // Module font/-folder fonts (no permission needed). System fonts are loaded
      // on demand via the "시스템 폰트 불러오기" (load system fonts) button in _onRender
      // (user gesture).
      let userFontModuleList = [];
      try { userFontModuleList = await feRegisterModuleFolderFonts(); } catch { /* no-op */ }

      return {
        ...context,
        values,
        choices:  CHOICES,
        ranges: FE_MENU_RANGES,
        userFontModuleList,
        localFontsSupported: feLocalFontsSupported(),
        warnings: { chatPortraitDup: feIsChatPortraitModuleActive() },
        isGM:     !!game.user?.isGM,
        // Rendered as the "이런 것들이 강제됩니다" (these are being forced) list. Read from
        // the LIVE core
        // settings registry rather than hardcoded in the template, so a Foundry
        // update that adds or drops a client setting cannot make the note lie.
        corePriorityKeys: feListCorePriorityKeys(),
        isDx3rd:  feIsDx3rdSystem() || feIsDx3rdFvttSystem(),
        isDnd5e:  feIsDnd5eSystem(),
        isLancer: feIsLancerSystem(),
        // Status UI (fe-dx3rd-resource-ui) works on both dx3rd and dnd5e.
        ruiSupported: feIsDx3rdSystem() || feIsDx3rdFvttSystem() || feIsDnd5eSystem(),
      };
    }

    _onRender(context, options) {
      super._onRender(context, options);

      // Wire form submit manually — AppV2's built-in form infrastructure requires
      // tag:"form" or contentTag:"form" for this.form to return non-null, and
      // neither works reliably across v13+v14. Wiring here is version-agnostic.
      try {
        const form = this.element?.querySelector?.("form");
        if (form) {
          form.setAttribute("autocomplete", "off");
          // Both submission paths validate changed fields, including fields on other tabs.
          form.noValidate = true;
          form.addEventListener("submit", e => FemaleEditionSettingsMenu.#onSaveAction.call(this, e));
        }
      } catch { /* no-op */ }

      try { this.#wireTabs(); } catch { /* no-op */ }

      // Live value readout for range sliders: keep <span class="fe-range-value"
      // data-for="NAME"> in sync with its <input type="range" name="NAME">.
      try {
        for (const range of this.element?.querySelectorAll?.('input[type="range"]') ?? []) {
          const out = this.element.querySelector(`.fe-range-value[data-for="${range.name}"]`);
          if (!out) continue;
          const sync = () => { out.textContent = range.value; };
          sync();
          range.addEventListener("input", sync);
        }
      } catch { /* no-op */ }

      // User-font controls: dropdown replacement toggle, picker -> input, live
      // preview, and on-demand system-font enumeration.
      try { this.#wireUserFontControls(); } catch { /* no-op */ }

      // Remember disabled values as well, in case the user enables their controls.
      try { this.#wireDependentControls(); } catch { /* no-op */ }
      try { this.#wireStagePortraitControls(); } catch { /* no-op */ }
      const form = this.element?.querySelector?.("form");
      if (form) this.#initialFields = this.#readForm(form, { disabled: true });
    }

    #wireStagePortraitControls() {
      const root = this.element;
      const layout = root?.querySelector('[name="stagePortraitLayout"]');
      if (!layout) return;
      const heightRow = root.querySelector('[name="stagePortraitHeight"]')?.closest(".form-group");
      const widthRow = root.querySelector('[name="stagePortraitWidth"]')?.closest(".form-group");
      const sync = () => {
        const inset = layout.value === "inset";
        // Hide without disabling so both independent values survive form saves.
        if (heightRow) heightRow.hidden = inset;
        if (widthRow) widthRow.hidden = !inset;
        for (const suffix of ["BoxWidth", "BoxHeight", "BoxBottom", "BoxLeft", "TextSize"]) {
          const basicRow = root.querySelector(`[name="stage${suffix}"]`)?.closest(".form-group");
          const insetRow = root.querySelector(`[name="stageInset${suffix}"]`)?.closest(".form-group");
          if (basicRow) basicRow.hidden = inset;
          if (insetRow) insetRow.hidden = !inset;
        }
      };
      layout.addEventListener("change", sync);
      sync();
    }

    // Wires up the "폰트" (fonts) section's user-font UI (added in fe-settings-menu.hbs):
    //   · the "유저 폰트 사용" (use user font) checkbox shows the user-font row and hides
    //     the module font dropdown (and vice-versa);
    //   · the picker <select> writes into the ceUserFontFamily text input;
    //   · the preview box live-renders whatever family the text input holds;
    //   · the "시스템 폰트 불러오기" (load system fonts) button enumerates installed fonts
    //     on click
    //     (a real user gesture, so the permission prompt only appears intentionally).
    #wireUserFontControls() {
      const root = this.element;
      if (!root) return;
      const enableToggle = root.querySelector('input[name="enableFonts"]');
      const useToggle = root.querySelector('input[name="ceUiUseUserFont"]');
      const moduleRow = root.querySelector(".fe-module-font-row");
      const userRow   = root.querySelector(".fe-user-font-row");
      const input     = root.querySelector('input[name="ceUserFontFamily"]');
      const picker    = root.querySelector("select.fe-user-font-picker");
      const sysGroup  = root.querySelector("optgroup.fe-user-font-system-group");
      const loadBtn   = root.querySelector("button.fe-load-system-fonts");
      const preview   = root.querySelector(".fe-user-font-preview");

      const applyVisibility = () => {
        const locked = !game.user?.isGM && feRead(S.GM_FONT_SETTINGS)?.enabled === true;
        const fontsEnabled = !!enableToggle?.checked;
        const userFontEnabled = !!useToggle?.checked;
        if (moduleRow) moduleRow.hidden = !fontsEnabled || userFontEnabled;
        if (userRow) userRow.hidden = !fontsEnabled || !userFontEnabled;
        if (enableToggle) enableToggle.disabled = locked;
        if (useToggle) useToggle.disabled = locked || !fontsEnabled;
        for (const key of [S.CANVAS_TEXT_FONT, S.CANVAS_DRAWING_FONT]) {
          const field = root.querySelector(`[name="${key}"]`);
          if (field) field.disabled = locked;
        }
        for (const field of moduleRow?.querySelectorAll("input, select, button, textarea") ?? []) {
          field.disabled = locked || !fontsEnabled;
        }
        for (const field of userRow?.querySelectorAll("input, select, button, textarea") ?? []) {
          field.disabled = locked || !fontsEnabled;
        }
      };
      const updatePreview = () => {
        if (!preview) return;
        const fam = String(input?.value ?? "").trim();
        preview.style.fontFamily = fam
          ? `${/["',]/.test(fam) ? fam : `"${fam}"`}, "FE CookieRun", sans-serif`
          : "";
      };

      enableToggle?.addEventListener("change", applyVisibility);
      useToggle?.addEventListener("change", applyVisibility);
      input?.addEventListener("input", updatePreview);
      picker?.addEventListener("change", () => {
        if (!picker.value) return;
        if (input) input.value = picker.value;
        updatePreview();
      });

      loadBtn?.addEventListener("click", async () => {
        loadBtn.disabled = true;
        const original = loadBtn.textContent;
        loadBtn.textContent = feLocalize("FE.Settings.Fonts.Loading");
        try {
          const fonts = await feQueryLocalFonts();
          if (sysGroup) {
            sysGroup.replaceChildren();
            for (const { family, label } of fonts) {
              const opt = document.createElement("option");
              opt.value = family;
              opt.textContent = label;
              sysGroup.appendChild(opt);
            }
          }
          loadBtn.textContent = fonts.length ? feFormat("FE.Settings.textContent2", { length: fonts.length }) : feLocalize("FE.Settings.Fonts.Denied");
        } catch {
          loadBtn.textContent = feLocalize("FE.Settings.Fonts.Failed");
        } finally {
          setTimeout(() => { loadBtn.disabled = false; loadBtn.textContent = original; }, 1500);
        }
      });

      applyVisibility();
      updatePreview();
    }

    // Refresh only the font fields in an open player menu, preserving edits in other tabs.
    syncGmFontSettings() {
      if (game.user?.isGM) return;
      const form = this.element?.querySelector("form");
      if (!form) return;
      form.elements[S.GM_FONT_SETTINGS].checked = !!feRead(S.GM_FONT_SETTINGS)?.enabled;
      for (const key of FE_FONT_SETTING_KEYS) {
        const field = form.elements[key];
        if (!field) continue;
        if (field.type === "checkbox") field.checked = !!feRead(key);
        else field.value = feRead(key);
      }
      form.elements[S.UI_ENABLE_FONTS].dispatchEvent(new Event("change"));
      form.elements[S.USER_FONT_FAMILY].dispatchEvent(new Event("input"));
      const fields = this.#readForm(form, { disabled: true });
      for (const key of FE_FONT_SETTING_KEYS) {
        if (Object.hasOwn(fields, key)) this.#initialFields[key] = fields[key];
        else delete this.#initialFields[key];
      }
    }

    // Keep a small, explicit list of settings whose subordinate value has no
    // effect until its controlling checkbox is enabled. Do not generalize this
    // into a convention: disabled form fields need matching save handling.
    #wireDependentControls() {
      const root = this.element;
      if (!root) return;
      const wire = (masterName, dependentNames) => {
        const master = root.querySelector(`[name="${masterName}"]`);
        const fields = dependentNames
          .map((name) => root.querySelector(`[name="${name}"]`))
          .filter(Boolean);
        if (!master || !fields.length) return;

        const sync = () => {
          const enabled = !!master.checked;
          for (const field of fields) {
            field.disabled = !enabled;
            field.closest(".form-group")?.classList.toggle("fe-setting-dependent-disabled", !enabled);
          }
        };
        master.addEventListener("change", sync);
        sync();
      };

      wire(S.COMBAT_TRACKER_HIDDEN_PARTIAL, [S.COMBAT_TRACKER_REVEAL_PC_HP]);
      wire(S.ATTR_PATH_HELPER, [S.ATTR_PATH_HELPER_SOURCE]);
      wire("stageAutoDecay", ["stageDecayTime"]);
      wire(S.TOKEN_SYNC_NAME, [S.TOKEN_SYNC_PLACED_NAME]);
    }

    #wireTabs() {
      const root = this.element;
      const buttons = Array.from(root?.querySelectorAll?.("[data-fe-settings-tab-button]") ?? []);
      const panels = Array.from(root?.querySelectorAll?.("[data-fe-settings-tab]") ?? []);
      if (!buttons.length || !panels.length) return;

      const visibleButtons = buttons.filter((button) => {
        const tab = button.dataset.feSettingsTabButton;
        const available = panels.some((panel) => panel.dataset.feSettingsTab === tab);
        button.hidden = !available;
        return available;
      });
      if (!visibleButtons.length) return;

      const available = new Set(visibleButtons.map((button) => button.dataset.feSettingsTabButton));
      let active = "general";
      try { active = localStorage.getItem(FE_SM_TAB_STORE) || active; } catch { /* no-op */ }
      if (!available.has(active)) active = visibleButtons[0].dataset.feSettingsTabButton;

      const select = (tab) => {
        for (const button of buttons) {
          const selected = button.dataset.feSettingsTabButton === tab;
          button.classList.toggle("active", selected);
          button.setAttribute("aria-selected", String(selected));
        }
        for (const panel of panels) panel.hidden = panel.dataset.feSettingsTab !== tab;
        try { localStorage.setItem(FE_SM_TAB_STORE, tab); } catch { /* no-op */ }
      };

      for (const button of visibleButtons) {
        button.addEventListener("click", () => select(button.dataset.feSettingsTabButton));
      }
      select(active);
    }

    static async #onSaveAction(event, _target) {
      event.preventDefault();
      const form = this.element?.querySelector?.("form");
      if (!form || this.#saving) return;
      const fields = this.#readForm(form);
      // A GM can edit this preference, then disable partial reveal before saving.
      // The field is now disabled, but its edited checkbox value still matters next time.
      const pcReveal = form.elements?.[S.COMBAT_TRACKER_REVEAL_PC_HP];
      if (pcReveal?.disabled) fields[S.COMBAT_TRACKER_REVEAL_PC_HP] = pcReveal.checked;
      const edits = Object.fromEntries(Object.entries(fields).filter(([key, value]) =>
        !Object.hasOwn(this.#initialFields, key) || !feValuesEqual(this.#initialFields[key], value)));
      for (const field of form.querySelectorAll?.("input:invalid, select:invalid, textarea:invalid") ?? []) {
        if (!field.validity.badInput && !Object.hasOwn(edits, field.name)) continue;
        const tab = field.closest("[data-fe-settings-tab]")?.dataset.feSettingsTab;
        if (tab) form.querySelector(`[data-fe-settings-tab-button="${tab}"]`)?.click();
        const row = field.closest(".form-group");
        if (row?.hidden) row.hidden = false;
        field.reportValidity();
        return;
      }
      if (feIsDnd5eSystem() && game.user?.isGM) {
        const conflict = feDamageLabelConflict(edits, feRead, globalThis.CONFIG?.DND5E);
        if (conflict) {
          const { slot, other } = conflict;
          form.querySelector?.('[data-fe-settings-tab-button="system"]')?.click();
          form.elements?.[slot.setting]?.focus();
          ui.notifications?.warn(other
            ? feFormat("FE.Settings.DuplicateDamageLabel", { slot: slot.idx, other: other.idx })
            : feFormat("FE.Settings.ReservedDamageLabel", { slot: slot.idx }));
          return;
        }
      }
      this.#saving = true;
      try {
        // If a partial write fails, retry every edited key, even one the user
        // subsequently puts back to its opening value.
        for (const key of Object.keys(edits)) delete this.#initialFields[key];
        if (await FemaleEditionSettingsMenu.#applyValues(edits)) await this.close();
      } finally { this.#saving = false; }
    }

    // Reset every setting to the module's own defaults (ALL_DEFAULTS), reusing the exact
    // same scope/permission gating as a normal save (non-GMs only reset their client-scope
    // keys; world/GM keys are left untouched). Then re-render so the fields show defaults.
    static async #onResetDefaults(event, _target) {
      event.preventDefault();
      if (this.#saving) return;
      const DialogV2 = foundry.applications.api.DialogV2;
      const ok = await DialogV2.confirm({
        window: { title: feLocalize("FE.Settings.Reset.Title") },
        content: `<p>${feLocalizeHTML("FE.Settings.content.Text1")} <b>${feLocalizeHTML("FE.Settings.content.Text2")}</b>${feLocalizeHTML("FE.Settings.content.Text3")}</p>`
          + `<p class="notes">${feLocalizeHTML("FE.Settings.content.Text12")}</p>`,
        modal: true,
      }).catch(() => false);
      if (!ok || this.#saving) return;
      this.#saving = true;
      try {
        const complete = await FemaleEditionSettingsMenu.#applyValues({ ...ALL_DEFAULTS }, { resetDefaults: true });
        if (complete) ui.notifications?.info(feLocalize("FE.Settings.Reset.Done"));
        await this.render();
      } finally { this.#saving = false; }
    }

    // Writes a flat key→value map into game.settings with full scope/permission gating.
    // Shared by the save action (edited form values) and reset (ALL_DEFAULTS).
    static async #applyValues(d, { resetDefaults = false } = {}) {
      // Fault-isolated writes. Each setter NEVER rejects: a single failing key
      // (unregistered on this core/version/system, validation error, permission)
      // must NOT abort the whole batch — otherwise the per-world capture below is
      // skipped and feHydrateWorldSettings silently reverts EVERY change on the next
      // reload (the long-standing "저장이 안 된다" = settings do not save recurrence).
      // Unregistered keys are
      // skipped (some settings are conditionally registered per system/version, but
      // are still listed unconditionally below), failures are collected and surfaced.
      const failed = [];
      let complete = true;
      const has = (key) => { try { return game.settings.settings.has(`${MODULE_ID}.${key}`); } catch { return false; } };
      const setOne = async (key, value) => {
        if (!has(key)) return;
        try { await game.settings.set(MODULE_ID, key, value); }
        catch (err) { failed.push(key); console.warn(feFormat("FE.Diagnostics.Settings.feRegisterSettingsMenu", { MODULE_ID: MODULE_ID, key: key }), err); }
      };
      const supplied = (key) => Object.hasOwn(d, key);
      const bool = (key) => supplied(key) && setOne(key, !!d[key]);
      // Snapshot before the batch so we can tell whether a reload-only key actually
      // changed — prompting on every save would be noise.
      const reloadKeyBefore = new Map();
      for (const key of FE_RELOAD_REQUIRED_KEYS) {
        if (!supplied(key) || !has(key)) continue;
        try { reloadKeyBefore.set(key, game.settings.get(MODULE_ID, key)); } catch { /* no-op */ }
      }
      const num = (key) => {
        if (d[key] == null || d[key] === "") return;
        const value = Number(d[key]);
        if (Number.isFinite(value)) return setOne(key, value);
      };
      const str = (key) => supplied(key) && setOne(key, d[key] == null ? ALL_DEFAULTS[key] : String(d[key]));
      const saveFonts = game.user?.isGM || !feRead(S.GM_FONT_SETTINGS)?.enabled;
      const nextChatFontChoice = String(d[S.CHAT_FONT_CHOICE] ?? ALL_DEFAULTS[S.CHAT_FONT_CHOICE]);
      const submittedFontKeys = [...FE_FONT_SETTING_KEYS].filter(key => key !== S.UI_USE_GEURIMILGI && supplied(key));

      try {
        // Save in parallel so the dialog closes in one round-trip instead of
        // sequential game.settings.set() calls. ceUiUseGeurimilgi is legacy/internal
        // state now and is derived from the mixed CookieRun + Geurimilgi preset.
        await Promise.all([
          // Base toggles
          bool(S.PRUNE_ENABLED), num(S.PRUNE_MAX_MESSAGES),
          bool(S.TYPING_ENABLED),
          // World-scoped (GM-only) typing visibility — non-GMs lack write permission
          ...(game.user?.isGM ? [bool(S.TYPING_SHOW_TO_PLAYERS)] : []),
          bool(S.UI_HIDE_PORTRAITS), bool(S.UI_STRIP_TEXTURES), bool(S.CHAT_CARD_ICON_CROP),
          bool(S.SC_COLLAPSE_ENABLED),
          bool(S.CORE_UI_TOKEN_PREVIEW), bool(S.CORE_UI_FILEPICKER_ENHANCEMENTS),
          ...(game.user?.isGM ? [
            bool(S.CORE_UI_FILEPICKER_UPLOAD_CURRENT), str(S.CORE_UI_FILEPICKER_UPLOAD_LOCATION),
          ] : []),
          bool(S.CORE_UI_SCENE_CONFIG_TABS),
          ...(feIsDnd5eSystem() ? [
            ...(game.user?.isGM ? [bool(S.ANTIMAGIC_FIELD)] : []),
            bool(S.DND5E_ITEM_RARITY_SELECT), bool(S.DND5E_ITEM_SHEET_FLAT),
          ] : []),
          ...(feIsLancerSystem() ? [bool(S.LANCER_CHAT_HEADER_USER_COLOR)] : []),
          bool(S.TOKEN_CONFIG_TWO_COLUMN),
          ...(game.user?.isGM ? [
            bool(S.TOKEN_SYNC_NAME), bool(S.TOKEN_SYNC_PLACED_NAME),
          ] : []),

          // Merge
          bool(S.MERGE_ENABLED), bool(S.MERGE_ONLY_TEXT), bool(S.MERGE_INCLUDE_ROLL_MESSAGES),
          bool(S.MERGE_INCLUDE_CHAT_CARDS),
          bool(S.MERGE_DIVIDER), num(S.MERGE_GROUP_SPACING),
          str(S.MERGE_MODE), str(S.MERGE_FOLLOW_HEADER_STYLE), str(S.MERGE_SPEAKER_BASIS),

          // Markdown / Edit
          bool(S.MARKDOWN_ENABLED), bool(S.CHAT_PASTE_PLAIN_TEXT), bool(S.EDIT_ENABLED),

          // GM priority (world-scoped — non-GMs lack write permission)
          ...(game.user?.isGM ? [
            bool(S.GM_PRIORITY_ENABLED), bool(S.GM_SPEAK_AS_SELF),
            bool(S.CORE_PRIORITY_ENABLED),
          ] : []),

          // Export
          bool(S.EXPORT_ENABLED), bool(S.EXPORT_AUTO_PRINT), bool(S.EXPORT_OPTIMIZE),
          bool(S.EXPORT_EMBED_FONTS), bool(S.EXPORT_EMBED_IMAGES),
          bool(S.EXPORT_EXCLUDE_WHISPERS),
          str(S.EXPORT_PRINT_IMAGE_MODE),
          // Hidden legacy preference: preserve it on ordinary saves, but honour
          // the reset action's promise to restore every registered setting.
          ...(resetDefaults ? [str(S.EXPORT_DESKTOP_EXTERNAL_MODE)] : []),

          // Fonts
          ...(saveFonts ? [
            ...submittedFontKeys.map(key => setOne(key, d[key])),
            ...(supplied(S.CHAT_FONT_CHOICE) ? [setOne(S.UI_USE_GEURIMILGI, nextChatFontChoice === "cookie")] : []),
          ] : []),

          // Style
          num(S.STYLE_CHAT_MESSAGE_SPACING), num(S.STYLE_HEADER_CONTENT_GAP),
          num(S.MERGE_INNER_GAP),            num(S.STYLE_BG_SATURATION),
          bool(S.STYLE_PAPER_OVERLAY_ENABLED),
          num(S.STYLE_ACTOR_NAME_SIZE),      num(S.STYLE_PLAYER_NAME_SIZE),
          num(S.STYLE_MESSAGE_TEXT_SIZE),    num(S.STYLE_CHATCARD_TEXT_SIZE),

          // User-color background
          bool(S.USE_USER_COLOR_BG), str(S.USER_COLOR_BG_BASE),
          str(S.USER_COLOR_BG_CUSTOM), num(S.USER_COLOR_ALPHA), bool(S.SYSTEM_MSG_COLOR),
          num(S.SYSTEM_MSG_ALPHA),
          bool(S.SYSTEM_MSG_BG_ENABLED), str(S.SYSTEM_MSG_BG_BASE),
          str(S.SYSTEM_MSG_BG_COLOR),
          bool(S.FORCE_NORMAL_MSG_COLOR),
          bool(S.CHAT_GROUP_OUTLINE), bool(S.MSG_BORDER_USER_COLOR),

          // Retro theme (general — visible/saved in all systems). The accent is
          // edited from the chat-control swatch, so only the reset path touches it.
          bool(S.UI_RETRO_THEME), bool(S.ACCENT_TEXT_OVERRIDE),
          ...(resetDefaults ? [str(S.DX3RD_PIXEL_ACCENT)] : []),

          // DND5e injection (world-scoped — only GM can set; fields hidden for non-GMs)
          ...(feIsDnd5eSystem() && game.user?.isGM ? [
            bool("injectCustomConditions"), str("condMatingName"), bool("injectCustomDamageTypes"),
            str("dmgCustom1"), str("dmgCustom2"), str("dmgCustom3"), str("dmgCustom4"),
            str("dmgCustom5"), str("dmgCustom6"), str("dmgCustom7"), str("dmgCustom8"),
          ] : []),

          // Status UI (dx3rd + dnd5e) — only when its fields are shown (ruiSupported),
          // else d[key] would be undefined and overwrite existing preferences.
          ...((feIsDx3rdSystem() || feIsDx3rdFvttSystem() || feIsDnd5eSystem()) ? [
            bool(S.DX3RD_RUI_ENABLED), bool(S.DX3RD_RUI_VISIBLE),
            bool(S.DX3RD_RUI_YIELD_TO_TRACKER),
            num(S.DX3RD_RUI_PORTRAIT_WIDTH), num(S.DX3RD_RUI_PANEL_WIDTH),
            num(S.DX3RD_RUI_CARD_HEIGHT),
          ] : []),

          // DX3rd-only (hidden on other systems).
          ...((feIsDx3rdSystem() || feIsDx3rdFvttSystem()) ? [
            num(S.DX3RD_CARD_BORDER_ALPHA),
          ] : []),

          // Chat images (upload path + size cap are world-scoped/GM-only)
          bool("chatImagesEnabled"), bool("chatImagesShowButton"),
          ...(game.user?.isGM ? [str("chatImagesUploadLocation"), num("chatImagesMaxUploadMB")] : []),

          // Conflict guard policy — world/GM (in FE_RELOAD_REQUIRED_KEYS → reload prompt on change)
          ...(game.user?.isGM ? [str("ceConflictGuardMode")] : []),

          // Image Hover — world/GM (permission/art) gated; client prefs always saved
          ...(game.user?.isGM ? [num("ihPermission"), str("ihArtType")] : []),
          bool("ihEnabled"), str("ihPosition"), num("ihSize"), num("ihSizeWide"), num("ihDelay"), num("ihMaxUpscale"),

          // Narrator — all world/GM
          ...(game.user?.isGM ? [
            bool("narratorEnabled"), num("narratorDurationMult"),
            bool("narratorShowCopyButton"),
            num("narratorPermNarrate"), num("narratorPermDescribe"), num("narratorPermAs"),
          ] : []),

          // Theatre — world/GM (enable/history/decay) gated; client box dims always saved.
          ...(game.user?.isGM ? [
            bool("stageEnabled"),
            bool("stageExcludeSystemMessages"),
            bool("stageRecallIncludeNonActor"),
            bool("stageAutoDecay"), num("stageDecayTime"),
          ] : []),
          bool("stageNameUserColor"),
          str("stagePortraitLayout"), num("stagePortraitHeight"), num("stagePortraitWidth"), num("stageBoxWidth"), num("stageBoxHeight"),
          num("stageBoxBottom"), num("stageBoxLeft"), num("stageTextSize"),
          num("stageInsetBoxWidth"), num("stageInsetBoxHeight"),
          num("stageInsetBoxBottom"), num("stageInsetBoxLeft"), num("stageInsetTextSize"),

          // Screen Panel — world/GM (in FE_RELOAD_REQUIRED_KEYS → reload prompt on change)
          ...(game.user?.isGM ? [bool(S.SCREEN_PANEL_ENABLED)] : []),
          // Screen Panel grid-snap — client-scoped (always saved for every user)
          bool(S.SCREEN_PANEL_GRID_SNAP),
          // Attribute name helper — client-scoped (always saved for every user)
          bool(S.ATTR_PATH_HELPER), bool(S.ATTR_PATH_HELPER_SOURCE),

          // Combat Tracker — world/GM (enabled[FE_RELOAD_REQUIRED_KEYS] + hide-defeated) gated;
          // client display prefs always saved (GM-priority forces them automatically).
          ...(game.user?.isGM ? [
            bool(S.COMBAT_TRACKER_ENABLED), bool(S.COMBAT_TRACKER_HIDE_DEFEATED), bool(S.COMBAT_TRACKER_REVEAL_PC_HP),
          ] : []),
          num(S.COMBAT_TRACKER_PORTRAIT_SIZE),
          str(S.COMBAT_TRACKER_ASPECT), str(S.COMBAT_TRACKER_ROUNDNESS),
          str(S.COMBAT_TRACKER_ALIGNMENT), str(S.COMBAT_TRACKER_PORTRAIT_IMAGE),
          bool(S.COMBAT_TRACKER_CENTER_TURN),
          bool(S.COMBAT_TRACKER_SHOW_INITIATIVE), bool(S.COMBAT_TRACKER_SHOW_DISPOSITION),
          bool(S.COMBAT_TRACKER_SHOW_HP), bool(S.COMBAT_TRACKER_DYNAMIC_PORTRAIT),
          str(S.COMBAT_TRACKER_DYNAMIC_PORTRAIT_LAYOUT), bool(S.COMBAT_TRACKER_HIDDEN_PARTIAL),
          str(S.COMBAT_TRACKER_DBP_HP_STYLE),
          num(S.COMBAT_TRACKER_DBP_SPIN_SEC), num(S.COMBAT_TRACKER_DBP_SPIN_JITTER_SEC),

          // Turn notice — world/GM gated (no reload key: hooks gate at event time);
          // the portrait size is client-scoped and always saved.
          ...(game.user?.isGM ? [
            bool(S.TURN_NOTICE_ENABLED), str(S.TURN_NOTICE_IMAGE),
            bool(S.TURN_NOTICE_SHOW_NEXT), bool(S.TURN_NOTICE_HIDDEN_HINT),
          ] : []),
          num(S.TURN_NOTICE_SIZE),

          // Music — world/GM (enabled[FE_RELOAD_REQUIRED_KEYS] + name/root/size); non-GMs lack write permission
          ...(game.user?.isGM ? [
            bool(S.MUSIC_ENABLED), str(S.MUSIC_PLAYLIST_NAME),
            str(S.MUSIC_UPLOAD_ROOT), num(S.MUSIC_MAX_MB),
          ] : []),

          // Token selection glow — client-scoped (GM-priority forces them automatically)
          bool(S.TOKEN_GLOW_ENABLED), bool(S.TOKEN_GLOW_HOVER), num(S.TOKEN_GLOW_STRENGTH),
          bool(S.TOKEN_GLOW_TARGET), bool(S.TOKEN_GLOW_SIGHTLINE),

          // Animated tile textures — client-scoped (GM-priority forces it automatically).
          // No reload key: fe-animated-tile.js always installs its hooks and its onChange
          // attaches/detaches in place, per the CLAUDE.md teardown corollary.
          bool(S.ANIMATED_TILE_ENABLED),

          // Chat portrait
          bool(CP.ENABLED), bool(CP.HIDE_WRAP), bool(CP.USE_TOKEN),
          num(CP.SIZE), num(CP.CARD_ICON_SIZE),
          str(CP.SHAPE), str(CP.BORDER_MODE), num(CP.BORDER_WIDTH),
          str(CP.BORDER_COLOR), str(CP.NAME_ALIGN),
          bool(CP.SHOW_IC), bool(CP.SHOW_OOC), bool(CP.SHOW_EMOTE),
          bool(CP.SHOW_WHISPER), bool(CP.SHOW_ROLL), bool(CP.SHOW_OTHER),
        ]);
        if (game.user?.isGM && (supplied(S.GM_FONT_SETTINGS) || submittedFontKeys.length)
          && !failed.some(key => FE_FONT_SETTING_KEYS.has(key))) {
          const enabled = supplied(S.GM_FONT_SETTINGS) ? d[S.GM_FONT_SETTINGS] === true : feRead(S.GM_FONT_SETTINGS)?.enabled === true;
          const fonts = { enabled };
          if (fonts.enabled) {
            for (const key of FE_FONT_SETTING_KEYS) fonts[key] = game.settings.get(MODULE_ID, key);
            if (fonts[S.UI_USE_USER_FONT]) {
              const folderFonts = await feRegisterModuleFolderFonts();
              const selected = folderFonts.find(font => font.family === fonts[S.USER_FONT_FAMILY]);
              if (selected) fonts.folderFontUrl = selected.url;
            }
          }
          if (!feValuesEqual(feRead(S.GM_FONT_SETTINGS), fonts)) await setOne(S.GM_FONT_SETTINGS, fonts);
        }
      } catch (err) {
        // setOne swallows per-key errors, so reaching here is unexpected — but never
        // let it skip the capture below.
        console.error(feFormat("FE.Diagnostics.Settings.feRegisterSettingsMenu2", { MODULE_ID: MODULE_ID }), err);
        complete = false;
        ui.notifications?.error(err);
      } finally {
        // ALWAYS persist the just-saved values into this world's per-world slice,
        // even if some individual keys failed. If this is skipped, feHydrateWorldSettings
        // re-applies the stale slice on the next reload and reverts everything that
        // DID save. The failure is logged loudly (not silently swallowed) so a future
        // recurrence names the offending key instead of vanishing.
        try {
          if (await feCaptureWorldSettings() === false) {
            complete = false;
            ui.notifications?.error(feLocalize("FE.Settings.feRegisterSettingsMenu2"));
          }
        } catch (err) {
          complete = false;
          console.error(feFormat("FE.Diagnostics.Settings.feRegisterSettingsMenu3", { MODULE_ID: MODULE_ID }), err);
          ui.notifications?.error(feLocalize("FE.Settings.feRegisterSettingsMenu2"));
        }
      }

      if (failed.length) {
        console.warn(feFormat("FE.Diagnostics.Settings.feRegisterSettingsMenu4", { MODULE_ID: MODULE_ID, value2: failed.length }), failed);
        ui.notifications?.warn(feFormat("FE.Settings.feRegisterSettingsMenu3", { value1: failed.join(", ") }));
      }

      // Not awaited: the caller closes this menu right after, and awaiting a modal here
      // would hold the settings window open behind it.
      //
      // `world` is derived from the SCOPE of whichever reload-only key actually moved, not
      // hardcoded: `reloadConfirm({world: true})` emits a "reload" socket to every connected
      // client (config.mjs:195). That is required for a world-scope key like the screen-panel
      // toggle — the setting changed for everyone, so everyone's page is now stale — and
      // wrong for a client-scope one like the scene-config tabs, which would reload the whole
      // table for one person's local preference. Core derives the same flag the same way in
      // its own SettingsConfig submit.
      const changedReloadKeys = [...reloadKeyBefore]
        .filter(([key, prev]) => { try { return game.settings.get(MODULE_ID, key) !== prev; } catch { return false; } })
        .map(([key]) => key);
      if (changedReloadKeys.length) {
        const world = changedReloadKeys.some((key) => {
          try { return game.settings.settings.get(`${MODULE_ID}.${key}`)?.scope === "world"; }
          catch { return false; }
        });
        foundry.applications.settings.SettingsConfig.reloadConfirm({ world })
          .catch((err) => console.warn(feFormat("FE.Diagnostics.Settings.feRegisterSettingsMenu5", { MODULE_ID: MODULE_ID }), err));
      }
      return complete && !failed.length;
    }
  }

    game.settings.registerMenu(MODULE_ID, "settingsMenu", {
      name: feLocalize("FE.Settings.Menu.Name"),
      label: feLocalize("FE.Settings.Menu.Open"),
      hint: feLocalize("FE.Settings.Menu.Hint"),
      icon: "fas fa-sliders-h",
      type: FemaleEditionSettingsMenu,
      restricted: false,
    });
  return FemaleEditionSettingsMenu;
}

Hooks.once("init", () => feRegisterSettingsMenu());

Hooks.on(`${MODULE_ID}.gmFontSettingsChanged`, () => {
  foundry.applications.instances?.get("fe-settings-menu")?.syncGmFontSettings();
});

export { feRegisterSettingsMenu };
