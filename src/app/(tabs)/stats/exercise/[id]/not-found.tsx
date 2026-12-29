import Link from "next/link";
import { MessageScreen } from "@/components/ui/MessageScreen";

export default function ExerciseNotFound() {
  return (
    <MessageScreen title="Exercise not found" message="It may have been removed.">
      <Link href="/stats" className="btn btn-primary">Back to Stats</Link>
    </MessageScreen>
  );
}
