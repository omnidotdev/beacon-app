import { useEffect, useId, useState } from "react";

import { useManagedModels, useProviders } from "@/hooks";
import {
  getAvailableModels,
  getDefaultModelId,
  getProviderDisplayName,
  resolveSelection,
} from "@/lib/models";

// Read by the chat transports when sending a turn, so the key must not change
const STORAGE_KEY = "beacon-selected-model";

const readStored = (): string | null => {
  if (typeof window === "undefined") return null;
  try {
    return localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
};

const writeStored = (modelId: string | null) => {
  try {
    if (modelId) localStorage.setItem(STORAGE_KEY, modelId);
    else localStorage.removeItem(STORAGE_KEY);
  } catch {
    // storage unavailable (private window); the selection lives in state only
  }
};

/**
 * The model every chat runs on, chosen once in Settings instead of per
 * message. Nothing picked means the recommended model: the gateway's default
 * for the user's plan, or the first model of a connected provider
 */
function DefaultModelSetting() {
  const selectId = useId();
  const { data: providersData, isLoading: providersLoading } = useProviders();
  // An explicit pick; null means "the default", which sends no override so the
  // gateway picks the model for the user's plan
  const [selectedModelId, setSelectedModelId] = useState<string | null>(
    readStored,
  );

  const configuredProviderIds =
    providersData?.providers
      .filter((p) => p.status === "configured")
      .map((p) => p.id) ?? [];

  const managedEnabled = configuredProviderIds.includes("omni_credits");
  const { data: managed, isFetched: managedFetched } =
    useManagedModels(managedEnabled);

  const grouped = getAvailableModels(configuredProviderIds, managed);
  const groupEntries = Object.entries(grouped);
  const defaultModelId = getDefaultModelId(grouped, managed);

  // Drop a stored pick that is no longer offered (the gateway refuses a model
  // outside Beacon's policy), once the lists it is checked against have loaded
  const listsLoaded = !!providersData && (!managedEnabled || managedFetched);
  useEffect(() => {
    if (!listsLoaded || !selectedModelId) return;
    const resolved = resolveSelection(selectedModelId, grouped, !!managed);
    if (resolved !== selectedModelId) {
      setSelectedModelId(resolved);
      writeStored(resolved);
    }
  }, [listsLoaded, selectedModelId, grouped, managed]);

  // Without a managed list (BYOK only) there is no gateway default to defer
  // to, so the first BYOK model is pinned
  const firstModelId = groupEntries[0]?.[1]?.[0]?.id;
  const hasManaged = !!grouped.omni_credits;
  useEffect(() => {
    if (listsLoaded && !hasManaged && !selectedModelId && firstModelId) {
      setSelectedModelId(firstModelId);
      writeStored(firstModelId);
    }
  }, [listsLoaded, hasManaged, selectedModelId, firstModelId]);

  const currentModelId = selectedModelId ?? defaultModelId ?? "";

  const handleChange = (modelId: string) => {
    // Picking the managed default clears the override so plan changes keep
    // applying
    const next =
      hasManaged && modelId === managed?.default_model ? null : modelId;
    setSelectedModelId(next);
    writeStored(next);
  };

  if (providersLoading || (managedEnabled && !managedFetched)) {
    return (
      <div className="h-10 w-full animate-pulse rounded-lg bg-surface-elevated" />
    );
  }

  if (groupEntries.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        Connect an AI provider under{" "}
        <a href="#ai-providers" className="text-primary hover:underline">
          AI Providers
        </a>{" "}
        to choose the model your chats use
      </p>
    );
  }

  return (
    <div>
      <label
        htmlFor={selectId}
        className="mb-1 block text-sm font-medium text-text"
      >
        Default model
      </label>
      <p className="mb-3 text-xs text-muted-foreground">
        Every chat uses this model. The recommended one is picked for you unless
        you choose another.
      </p>
      <select
        id={selectId}
        value={currentModelId}
        onChange={(e) => handleChange(e.target.value)}
        className="w-full rounded-lg border border-border bg-surface-elevated px-3 py-2 text-sm text-text focus:border-primary focus:outline-none"
      >
        {groupEntries.map(([providerId, models]) => (
          <optgroup key={providerId} label={getProviderDisplayName(providerId)}>
            {models.map((model) => (
              <option key={model.id} value={model.id}>
                {model.id === defaultModelId
                  ? `${model.name} (recommended)`
                  : model.name}
              </option>
            ))}
          </optgroup>
        ))}
      </select>
    </div>
  );
}

export default DefaultModelSetting;
