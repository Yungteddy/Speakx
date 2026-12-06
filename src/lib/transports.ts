import type { BluetoothDeviceInfo } from '../types/speakx';

export interface BluetoothScanResult {
  supported: boolean;
  device?: BluetoothDeviceInfo;
  message: string;
}

interface NavigatorWithBluetooth extends Navigator {
  bluetooth?: {
    requestDevice: (options: {
      acceptAllDevices?: boolean;
      optionalServices?: string[];
    }) => Promise<{
      id: string;
      name?: string;
      gatt?: {
        connected: boolean;
        connect: () => Promise<unknown>;
      };
    }>;
  };
}

export function isBluetoothSupported(): boolean {
  return typeof navigator !== 'undefined' && Boolean((navigator as NavigatorWithBluetooth).bluetooth);
}

export async function scanNearbyBluetoothDevice(): Promise<BluetoothScanResult> {
  const nav = navigator as NavigatorWithBluetooth;
  if (!nav.bluetooth) {
    return {
      supported: false,
      message: 'Web Bluetooth requires Chrome or Edge on desktop/Android over HTTPS.',
    };
  }

  try {
    const device = await nav.bluetooth.requestDevice({
      acceptAllDevices: true,
      optionalServices: ['generic_access', 'device_information', 'battery_service'],
    });

    let connected = false;
    if (device.gatt) {
      try {
        await device.gatt.connect();
        connected = device.gatt.connected;
      } catch {
        connected = false;
      }
    }

    return {
      supported: true,
      device: {
        id: device.id,
        name: device.name || 'Unnamed BLE Device',
        connected,
        pairedAt: Date.now(),
      },
      message: connected
        ? `Connected to ${device.name || 'BLE device'} via GATT.`
        : `Paired ${device.name || 'BLE device'} for proximity identification.`,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Bluetooth scan cancelled.';
    if (msg.toLowerCase().includes('cancel')) {
      return { supported: true, message: 'Bluetooth device selection cancelled.' };
    }
    return {
      supported: true,
      message: msg,
    };
  }
}

export async function requestMotionSensorPermission(): Promise<boolean> {
  const MotionEvt = window.DeviceMotionEvent as unknown as {
    requestPermission?: () => Promise<'granted' | 'denied'>;
  };
  if (MotionEvt && typeof MotionEvt.requestPermission === 'function') {
    try {
      const result = await MotionEvt.requestPermission();
      return result === 'granted';
    } catch {
      return false;
    }
  }
  return typeof window !== 'undefined' && 'DeviceMotionEvent' in window;
}

export function detectDeviceLabel(): string {
  if (typeof navigator === 'undefined') return 'Web Unit';
  const ua = navigator.userAgent;
  if (/iPhone/i.test(ua)) return 'iPhone';
  if (/iPad/i.test(ua)) return 'iPad';
  if (/Android/i.test(ua)) return 'Android Phone';
  if (/Mac/i.test(ua)) return 'Mac Studio';
  if (/Windows/i.test(ua)) return 'Windows PC';
  return 'Web Radio';
}
