export interface BridgedPluginParam {
  id: string;
  label: string;
  min: number;
  max: number;
  step: number;
  default: number;
  unit: string;
}

export interface BridgedPlugin {
  id: string;
  name: string;
  vendor?: string;
  format: 'VST3' | 'AU' | string;
  category?: string;
  path?: string;
  source?: string;
  params?: BridgedPluginParam[];
}

export async function fetchBridgedVstPlugins(): Promise<{
  bridgeConnected: boolean;
  builtinPlugins: BridgedPlugin[];
  diskPlugins: BridgedPlugin[];
}> {
  try {
    const res = await fetch('/api/vst/plugins');
    if (!res.ok) throw new Error('Bridge offline');
    return await res.json();
  } catch {
    return {
      bridgeConnected: false,
      builtinPlugins: [],
      diskPlugins: [],
    };
  }
}

export function downloadLocalVstBridgeScript(): void {
  const a = document.createElement('a');
  a.href = '/api/vst/agent.mjs';
  a.download = 'prodbooth-vst-bridge.mjs';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
}
