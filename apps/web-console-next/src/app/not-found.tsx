import { SwStatusScreen } from "@/components/splits/sw-status-screen";

/** Every unmatched URL lands here, in SplitEco's own look. */
export default function NotFound() {
  return <SwStatusScreen mark="?" title="Page not found" message="That link doesn't go anywhere. It may be old, or mistyped." />;
}
