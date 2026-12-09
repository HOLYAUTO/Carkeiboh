/** 表示している1台の記録から、ウィジェットの材料（WidgetVehicleSnapshot）を作る */
import { summarizeCosts } from '@domain/costs.ts';
import { toJstDate } from '@domain/dates.ts';
import type { VehicleBundle } from '../data/rows';
import type { WidgetVehicleSnapshot } from './content';

export function widgetSnapshot(bundle: VehicleBundle, userId: string | null): WidgetVehicleSnapshot {
  const { vehicle, state, today, expenses } = bundle;
  const monthKey = today.slice(0, 7);
  const items = expenses.map((e) => ({ date: e.spent_on, amountYen: e.amount_yen, category: e.category }));
  const oil = state.oil?.forecast ?? null;
  return {
    id: vehicle.id,
    name: vehicle.name,
    unit: vehicle.distance_unit === 'mile' ? 'mile' : 'km',
    asOf: today,
    shared: userId != null && vehicle.user_id !== userId,
    upcoming: state.upcoming.map((u) => ({
      kind: u.kind,
      label: u.label,
      dueOn: u.dueOn,
      estimated: u.estimated,
      ...(u.deadlineKind ? { deadlineKind: u.deadlineKind } : {}),
    })),
    oil: oil ? { remainingKm: oil.remainingKm, kmPerDay: oil.kmPerDay } : null,
    month: {
      key: monthKey,
      totalYen: summarizeCosts(items, state.readings, 'month', today).totalYen,
      count: expenses.filter((e) => e.spent_on.startsWith(monthKey) && e.spent_on <= today).length,
    },
    notifications: bundle.notifications.slice(0, 3).map((n) => ({ title: n.title, body: n.body, sentOn: toJstDate(new Date(n.sent_at)) })),
    lastOdoOn: state.readings.at(-1)?.date ?? null,
    deliveredOn: vehicle.delivered_on ?? vehicle.purchased_on ?? null,
  };
}
