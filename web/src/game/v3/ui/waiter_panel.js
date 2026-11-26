// Port of scripts/v3/ui/waiter_panel.gd @ 4d42830 (Godot 4.7.2). Keep in step.
import { StaffPanel } from './staff_panel.js';

// Retired in 0.3.4 (round 2 step 2, docs/round2/ui-proposal.md §3.4): every
// person is hired and upgraded in STAFF (StaffPanel, UiRoot.open_staff), and
// its row builders live in StaffRows. Kept as a thin wrapper for old callers:
// STAFF opened on the WAITERS tab. UiRoot no longer creates it.
export class WaiterPanel extends StaffPanel {
  _before_open() {
    this.tab = 'waiters';
    super._before_open();
  }
}
