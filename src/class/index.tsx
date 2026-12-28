import { lazy, Suspense, type ComponentType } from "react";
import "./class.css";

// Each page is loaded only when its route opens. Lane A replaces the inside of these files.
const SignIn = lazy(() => import("./teach/SignIn"));
const ClassPage = lazy(() => import("./teach/ClassPage"));
const AssignmentForm = lazy(() => import("./teach/AssignmentForm"));
const Board = lazy(() => import("./teach/Board"));
const StudentDetail = lazy(() => import("./teach/StudentDetail"));
const Sheets = lazy(() => import("./teach/Sheets"));
const Join = lazy(() => import("./join/Join"));
const ClassHome = lazy(() => import("./join/ClassHome"));
const Submit = lazy(() => import("./join/Submit"));
const Settings = lazy(() => import("./Settings"));

/** `segments` is the address split at each `/`, starting with the area, so a page reads its id from segments[2]. */
export interface PageProps { segments: string[] }

/** Picks the page for `#/teach`, `#/join` and `#/class`. */
function pageOf(segments: string[]): ComponentType<PageProps> {
  const [area, first, , rest] = segments;
  if (area === "teach") {
    if (first === "class" && rest === "new") return AssignmentForm;
    if (first === "class") return ClassPage;
    if (first === "assignment" && rest === "edit") return AssignmentForm;
    if (first === "assignment" && rest === "sheets") return Sheets;
    if (first === "assignment" && rest === "student") return StudentDetail;
    if (first === "assignment") return Board;
    return SignIn;
  }
  if (area === "join") return Join;
  if (area === "class") return first === undefined ? ClassHome : Submit;
  if (area === "settings") return Settings;
  return SignIn;
}

export default function ClassArea({ segments }: PageProps) {
  const Page = pageOf(segments);
  return (
    <Suspense fallback={<main className="defend"><p role="status">Loading...</p></main>}>
      <Page segments={segments} />
    </Suspense>
  );
}
