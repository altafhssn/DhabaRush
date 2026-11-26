// Port of scripts/v3/core/fmt.gd @ 4d42830 (Godot 4.7.2). Keep in step.
//
// Number formats for Dhaba Rush v0.3 (spec section 3.6; UX fix D6,
// docs/ux_audit/build-contract.md §3.2, 2026-10-22).
// Money is stored in REFERENCE units everywhere (first chai = 1.00) and shown
// multiplied by MONEY_DISPLAY_SCALE (first chai = Rs 10). Only the money
// helpers (money, price, sale, income, per_min, rupee, progress with money)
// apply the scale; time and per-minute counts do not.
//
// Two modes (static `indian`, set by Game from its saved "num_format": the
// device locale en_IN / hi_IN by default, a Settings toggle overrides):
// intl groups 1,234,567 and abbreviates with K / M / B / T / Qa / Qi;
// indian groups 12,34,567 and abbreviates with L (lakh) and Cr (crore) up
// to 999 Cr, then falls back to the intl suffixes on the rupee value. Never
// "K Cr", "L Cr" or "Cr Cr".
//
// Rules (applied to the DISPLAYED value d):
//   money/price/sale/rupee:
//     d < 1,000             2 decimals unless whole ("766.10", "500", "5")
//     1,000 <= d < 100,000  rounded whole, grouped ("1,500", "99,999")
//     d >= 100,000          3 significant digits + suffix: intl "100K",
//                           "1.23M", "999B" (no space); indian "1.00 L",
//                           "12.3 L", "999 Cr", from 1e10 "10.0B". A mantissa
//                           rounding to the next unit moves up ("1.00M");
//                           beyond 999Qi "1.00e21".
//   income:   < 1,000 always 2 decimals ("544.28"); >= 1,000 whole, grouped
//             ("1,500"); >= 100,000 suffix.
//   per_min:  rounded whole, grouped ("1,072"); >= 100,000 suffix.
//   secs:     "2 s", "1.95 s".  level: "Lv 25".  rate1: "12.0/min".
//   Negative values keep the leading "-".
//
// Hindi (launch blockers track B; Loc sets `hindi`): the same rules with the
// unit words in Hindi: lakh / crore "लाख" / "करोड़" ("2.50 लाख"), seconds
// "से॰", minutes "मिनट" ("12.0/मिनट"), level "लेवल 25". Digits stay 0-9 and
// the intl suffixes (K, M, B ...) stay Latin.
import {
  RefCounted, absf, absi, roundf, ceilf, floorf, maxf, minf, snappedf, log, pow, idiv, int, float, str, fmt,
} from '../../../gd/index.js';

const MONEY_DISPLAY_SCALE = 10.0;
const RUPEE = '₹';
const INT_FROM = 1000.0;        // displayed values at/above this drop their decimals
const BIG_FROM = 100000.0;      // 1 lakh / 100K: switch to suffixes
// intl suffixes from 1e3 up (only used from BIG_FROM); beyond Qi: "1.23e21".
const INTL_SUFFIX = ['K', 'M', 'B', 'T', 'Qa', 'Qi'];
// Indian mode: lakh up to 1 crore, crore up to INDIAN_TOP, then intl.
const LAKH = 1.0e5;
const CRORE = 1.0e7;
const INDIAN_TOP = 1.0e10;

export class Fmt extends RefCounted {
  static MONEY_DISPLAY_SCALE = MONEY_DISPLAY_SCALE;
  static RUPEE = RUPEE;
  static INT_FROM = INT_FROM;
  static BIG_FROM = BIG_FROM;
  static INTL_SUFFIX = INTL_SUFFIX;
  static LAKH = LAKH;
  static CRORE = CRORE;
  static INDIAN_TOP = INDIAN_TOP;

  /** true: lakh / crore suffixes and 12,34,567 grouping (Game sets it). */
  static indian = false;
  /** true: unit words in Hindi (Loc sets it with the language). */
  static hindi = false;

  static set_indian(on) {
    Fmt.indian = on;
  }

  static set_hindi(on) {
    Fmt.hindi = on;
  }

  /** Unit words of the current language. */
  static unit_s() {
    return Fmt.hindi ? ' से॰' : ' s';
  }

  static unit_min() {
    return Fmt.hindi ? '/मिनट' : '/min';
  }

  /** Reference units -> displayed rupees (float). */
  static display(v) {
    return v * MONEY_DISPLAY_SCALE;
  }

  /** HUD cash pill value (no currency sign; the pill has a note icon). */
  static money(v) {
    return Fmt._money_rule(v * MONEY_DISPLAY_SCALE);
  }

  /** Prices and costs on buttons ("BUILD 2,000", "UPGRADE 25.50"). */
  static price(v) {
    return Fmt._money_rule(v * MONEY_DISPLAY_SCALE);
  }

  /** Floating sale number: price format, no "+" and no currency sign. */
  static sale(v) {
    return Fmt._money_rule(v * MONEY_DISPLAY_SCALE);
  }

  /** Price with the rupee sign, for sentences ("Earn ₹1,000 for the dhaba"). */
  static rupee(v) {
    return RUPEE + Fmt._money_rule(v * MONEY_DISPLAY_SCALE);
  }

  /** Income stat (MAX INCOME): below 1,000 always 2 decimals ("544.28",
   *  "300.00"); from 1,000 a whole grouped number ("1,500"); from 100,000 the
   *  suffix rule. */
  static income(v) {
    const d = v * MONEY_DISPLAY_SCALE;
    const a = absf(d);
    let s;
    const cents = int(roundf(a * 100.0));
    if (cents < int(INT_FROM) * 100) {
      const whole = idiv(cents, 100);
      const frac = cents % 100;
      s = fmt('%d.%02d', whole, frac);
    } else {
      s = Fmt._whole_rule(a);
    }
    return d < -0.005 ? '-' + s : s;
  }

  /** HUD "/min" row: the rounded money rate ("1,072"), suffix from 100,000. */
  static per_min(v) {
    const d = v * MONEY_DISPLAY_SCALE;
    const a = absf(d);
    const s = Fmt._whole_rule(a);
    return d <= -0.5 ? '-' + s : s;
  }

  /** A countdown: "3:00", "10:00", "1:05:00" (whole seconds, rounded up). */
  static clock(sec) {
    const s = int(ceilf(maxf(0.0, sec)));
    if (s >= 3600) {
      return fmt('%d:%02d:%02d', idiv(s, 3600), idiv(s, 60) % 60, s % 60);
    }
    return fmt('%d:%02d', idiv(s, 60), s % 60);
  }

  /** Processing time: "2 s", "1.95 s" (no scale). */
  static secs(v) {
    const c = snappedf(v, 0.01);
    if (Fmt._whole(c)) {
      return fmt('%d', int(roundf(c))) + Fmt.unit_s();
    }
    return fmt('%.2f', c) + Fmt.unit_s();
  }

  /** Station level: "Lv 25" ("लेवल 25"). */
  static level(n) {
    return fmt(Fmt.hindi ? 'लेवल %d' : 'Lv %d', n);
  }

  /** Galla rate: one decimal ("12.0/min") (no scale). */
  static rate1(v) {
    return fmt('%.1f', v) + Fmt.unit_min();
  }

  /** Floor to a whole number ("24" for the galla header "24/MIN") (no scale). */
  static int_floor(v) {
    return Fmt.group(int(floorf(v + 0.0001)));
  }

  /** Plain count with Indian grouping (no scale). */
  static count(n) {
    return Fmt.group(n);
  }

  /** Percentage from a 0..1 ratio ("67%"). */
  static pct(ratio) {
    return fmt('%d%%', int(roundf(ratio * 100.0)));
  }

  /** "n/max" counts ("SEATS 8/20", "WAITERS 1/3") (no scale). */
  static frac(n, m) {
    return fmt('%s/%s', Fmt.group(n), Fmt.group(m));
  }

  /** Multiplier ("×1.05", "×1.10") - waiter speed (no scale). */
  static mult(v) {
    return fmt('×%.2f', v);
  }

  /** Gain of a multiplier as a percentage ("+5%" for 1.05, "+10.3%" for
   *  1.1025) (no scale). */
  static pct_gain(m) {
    const p = snappedf((m - 1.0) * 100.0, 0.1);
    if (Fmt._whole(p)) {
      return fmt('%+d%%', int(roundf(p)));
    }
    return fmt('%+.1f%%', p);
  }

  /** Short wait in seconds with one decimal below 10 ("4.2 s", "12 s") -
   *  AVG FOOD WAIT (no scale). */
  static wait_secs(v) {
    const a = maxf(0.0, v);
    if (a < 9.95) {
      return fmt('%.1f', a) + Fmt.unit_s();
    }
    return fmt('%d', int(roundf(a))) + Fmt.unit_s();
  }

  /** Task bar "x/y". Money tasks show displayed rupees without decimals. */
  static progress(p, target, is_money = false) {
    if (is_money) {
      const pd = minf(p, target) * MONEY_DISPLAY_SCALE;
      return fmt('%s/%s', Fmt.int_floor(pd), Fmt._money_rule(target * MONEY_DISPLAY_SCALE));
    }
    return fmt('%s/%s', Fmt.int_floor(minf(p, target)), Fmt.int_floor(target));
  }

  /** Digit grouping of the current mode: indian 1234567 -> "12,34,567",
   *  intl -> "1,234,567". */
  static group(n) {
    n = int(n);   // web: `n: int` in GDScript converts a float argument (truncates)
    let s = str(absi(n));
    if (s.length > 3) {
      let head = s.substr(0, s.length - 3);
      let out = s.substr(s.length - 3);
      const step = Fmt.indian ? 2 : 3;
      while (head.length > step) {
        out = head.substr(head.length - step) + ',' + out;
        head = head.substr(0, head.length - step);
      }
      if (head.length > 0) {
        out = head + ',' + out;
      }
      s = out;
    }
    return n < 0 ? '-' + s : s;
  }

  /** Suffix form of an already-DISPLAYED value (tests; the money rule's top
   *  band): below 100,000 a whole grouped number. */
  static big(d) {
    const s = Fmt._whole_rule(absf(d));
    return d <= -0.5 ? '-' + s : s;
  }

  // ---------------------------------------------------------------- internals
  /** Shared money/price rule on an already-scaled value. */
  static _money_rule(d) {
    const a = absf(d);
    const c = snappedf(a, 0.01);
    let s;
    if (c >= INT_FROM) {
      s = Fmt._whole_rule(a);
    } else if (Fmt._whole(c)) {
      s = str(int(roundf(c)));
    } else {
      s = fmt('%.2f', c);
    }
    return d < -0.005 ? '-' + s : s;
  }

  /** Whole grouped number below BIG_FROM (after rounding), else the suffix rule. */
  static _whole_rule(a) {
    const r = roundf(a);
    if (r < BIG_FROM) {
      return Fmt.group(int(r));
    }
    return Fmt._big(a);
  }

  /** Suffix rule for a >= BIG_FROM (displayed, non-negative). */
  static _big(a) {
    if (Fmt.indian && a < INDIAN_TOP) {
      let t = Fmt._sig3(a, LAKH, CRORE, Fmt.hindi ? ' लाख' : ' L');
      if (t !== '') {
        return t;
      }
      t = Fmt._sig3(a, CRORE, INDIAN_TOP, Fmt.hindi ? ' करोड़' : ' Cr');
      if (t !== '') {
        return t;
      }
    }
    let div = 1000.0;
    for (const suf of INTL_SUFFIX) {
      const u = Fmt._sig3(a, div, div * 1000.0, suf);
      if (u !== '') {
        return u;
      }
      div *= 1000.0;
    }
    return Fmt._sci(a);
  }

  /** Beyond the last suffix: "1.23e21" (GDScript's % has no %e). */
  static _sci(a) {
    let e = int(floorf(log(a) / log(10.0)));
    let m = roundf(a / pow(10.0, float(e)) * 100.0) / 100.0;
    if (m >= 10.0) {
      m /= 10.0;
      e += 1;
    }
    return fmt('%.2fe%d', m, e);
  }

  /** a / unit with 3 significant digits + suffix when a lies in [unit, next)
   *  after rounding ("" otherwise: the caller tries the next unit). */
  static _sig3(a, unit, next, suffix) {
    if (a < unit * 0.9995) {
      return '';
    }
    const m = a / unit;
    let r;
    let fmt_;   // GDScript `fmt` (renamed: the runtime's fmt() formats it)
    if (m < 9.995) {
      r = roundf(m * 100.0) / 100.0;
      fmt_ = '%.2f';
    } else if (m < 99.95) {
      r = roundf(m * 10.0) / 10.0;
      fmt_ = '%.1f';
    } else {
      r = roundf(m);
      fmt_ = '%.0f';
    }
    if (r * unit >= next * 0.99999) {
      return '';
    }
    return fmt(fmt_, r) + suffix;
  }

  static _whole(c) {
    return absf(c - roundf(c)) < 0.001;
  }
}
