import Link from "next/link";
import { MessageScreen } from "@/components/ui/MessageScreen";

export default function NotFound() {
  return (
    <MessageScreen title="Page not found" message="This address doesn't lead anywhere in Axis.">
      <Link href="/dashboard" className="btn btn-primary">Go to dashboard</Link>
    </MessageScreen>
  );
}
