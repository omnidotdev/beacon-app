/**
 * Keep the Android shell's exact system-bar insets across page reloads.
 *
 * The patched MainActivity (scripts/patchAndroidMainActivity.ts) measures the
 * real status-bar and nav-bar heights, sets them as inline `--safe-top` /
 * `--safe-bottom` on <html>, then fires `native-insets`. An inline style lives
 * only as long as the document, so any reload, or a cold start where the
 * measurement lands before the page, drops them and content slides under the
 * system bars until the shell measures again. Saving the last measured values
 * and restoring them on load keeps the layout exact in between
 */

export const NATIVE_INSETS_EVENT = "native-insets";

const STORAGE_KEY = "native-insets";
const INSET_VARS = ["--safe-top", "--safe-bottom"] as const;

type Insets = Partial<Record<(typeof INSET_VARS)[number], string>>;

/** The part of <html> this module touches */
interface InsetRoot {
  style: Pick<CSSStyleDeclaration, "getPropertyValue" | "setProperty">;
}

type InsetStorage = Pick<Storage, "getItem" | "setItem">;

/** A stored inset must be a plain pixel length, never arbitrary CSS */
const isPixelLength = (value: unknown): value is string =>
  typeof value === "string" && /^\d+(\.\d+)?px$/.test(value);

/** Save the insets the native shell set inline, if it set any */
export const persistNativeInsets = (
  root: InsetRoot,
  storage: InsetStorage = localStorage,
): void => {
  const insets: Insets = {};
  for (const name of INSET_VARS) {
    const value = root.style.getPropertyValue(name).trim();
    if (isPixelLength(value)) insets[name] = value;
  }
  if (Object.keys(insets).length === 0) return;

  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(insets));
  } catch {
    // Storage disabled: the shell re-measures on the next insets change
  }
};

/**
 * Apply the last saved insets, without overriding values the shell already set
 * on this document
 */
export const restoreNativeInsets = (
  root: InsetRoot,
  storage: InsetStorage = localStorage,
): void => {
  let insets: Insets;
  try {
    insets = JSON.parse(storage.getItem(STORAGE_KEY) ?? "{}");
  } catch {
    return;
  }

  for (const name of INSET_VARS) {
    const value = insets?.[name];
    if (isPixelLength(value) && !root.style.getPropertyValue(name)) {
      root.style.setProperty(name, value);
    }
  }
};

/**
 * Restore saved insets now and save every new measurement from the shell.
 * Returns the cleanup for the event listener
 */
export const syncNativeInsets = (
  root: InsetRoot,
  events: Pick<
    EventTarget,
    "addEventListener" | "removeEventListener"
  > = window,
  storage: InsetStorage = localStorage,
): (() => void) => {
  restoreNativeInsets(root, storage);
  persistNativeInsets(root, storage);

  const onMeasure = () => persistNativeInsets(root, storage);
  events.addEventListener(NATIVE_INSETS_EVENT, onMeasure);

  return () => events.removeEventListener(NATIVE_INSETS_EVENT, onMeasure);
};
