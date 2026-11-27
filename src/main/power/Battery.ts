import { EventEmitter } from 'node:events';
import { powerMonitor } from 'electron';

export class BatteryMonitor extends EventEmitter {
  private onBattery = false;

  start(): void {
    try {
      this.onBattery = powerMonitor.isOnBatteryPower();
    } catch {
      this.onBattery = false;
    }

    powerMonitor.on('on-battery', () => {
      if (!this.onBattery) {
        this.onBattery = true;
        this.emit('change', true);
      }
    });

    powerMonitor.on('on-ac', () => {
      if (this.onBattery) {
        this.onBattery = false;
        this.emit('change', false);
      }
    });
  }

  isOnBattery(): boolean {
    return this.onBattery;
  }
}
