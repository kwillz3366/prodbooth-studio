// Hardware Web MIDI API bridge for external USB MIDI keyboards, drum pads, sustain & pitch bend.

export interface WebMidiHandlers {
  onNoteOn: (midi: number, velocity: number) => void;
  onNoteOff?: (midi: number) => void;
  onSustain?: (down: boolean) => void;
  onControlChange?: (cc: number, value: number, channel: number) => void;
  onDevicesChanged?: (names: string[]) => void;
}

class WebMidiController {
  private access: MIDIAccess | null = null;
  private handlers: WebMidiHandlers | null = null;
  private deviceNames: string[] = [];

  public isSupported(): boolean {
    return typeof navigator !== 'undefined' && typeof navigator.requestMIDIAccess === 'function';
  }

  public getDeviceNames(): string[] {
    return this.deviceNames;
  }

  public async connect(handlers: WebMidiHandlers): Promise<string[]> {
    this.handlers = handlers;
    if (!this.isSupported()) {
      this.deviceNames = [];
      handlers.onDevicesChanged?.([]);
      return [];
    }
    try {
      this.access = await navigator.requestMIDIAccess({ sysex: false });
      const bindAll = () => {
        if (!this.access) return;
        const names: string[] = [];
        this.access.inputs.forEach((input) => {
          names.push(input.name || 'USB MIDI Controller');
          input.onmidimessage = (evt) => this.handleMessage(evt);
        });
        this.deviceNames = names;
        this.handlers?.onDevicesChanged?.(names);
      };
      this.access.onstatechange = bindAll;
      bindAll();
      return this.deviceNames;
    } catch {
      this.deviceNames = [];
      handlers.onDevicesChanged?.([]);
      return [];
    }
  }

  private handleMessage(evt: MIDIMessageEvent) {
    if (!evt.data || evt.data.length < 2 || !this.handlers) return;
    const status = evt.data[0] & 0xf0;
    const d1 = evt.data[1];
    const d2 = evt.data.length > 2 ? evt.data[2] : 0;

    if (status === 0x90 && d2 > 0) {
      this.handlers.onNoteOn(d1, d2);
    } else if (status === 0x80 || (status === 0x90 && d2 === 0)) {
      this.handlers.onNoteOff?.(d1);
    } else if (status === 0xb0) {
      if (d1 === 64) {
        this.handlers.onSustain?.(d2 >= 64);
      }
      this.handlers.onControlChange?.(d1, d2, evt.data[0] & 0x0f);
    }
  }
}

export const webMidiController = new WebMidiController();
