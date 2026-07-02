"use client";

import { CalendarMonth } from "@/components/calendar/CalendarMonth";
import { buildCalendarActiveDays, type CalendarActivity, type CalendarDatePlan } from "@/lib/calendar";
import { dateKeyToLocalDate } from "@/lib/time-zone";

interface Props {
  streak: number;
  activities: CalendarActivity[];
  datePlans: CalendarDatePlan[];
  todayKey: string;
}

export function CalendarStreak({ streak, activities, datePlans, todayKey }: Props) {
  const today = dateKeyToLocalDate(todayKey);
  const activeDays = buildCalendarActiveDays(activities, datePlans, today);

  return (
    <CalendarMonth
      year={today.getFullYear()}
      month={today.getMonth()}
      activeDays={activeDays}
      badge={streak > 0 ? `${streak} day streak` : null}
      today={today}
    />
  );
}
