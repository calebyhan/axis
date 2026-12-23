import Link from "next/link";
import { MessageScreen } from "@/components/ui/MessageScreen";

export default function ActivityNotFound() {
  return (
    <MessageScreen title="Activity not found" message="It may have been deleted here or on Strava.">
      <Link href="/activity" className="btn btn-primary">See all activities</Link>
    </MessageScreen>
  );
}
