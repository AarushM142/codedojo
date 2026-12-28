import { useUnsaved } from "../store";
import { downloadWork } from "./Recover";

/** Placed above every page. Without it, work the browser would not store is lost without a word. */
export function StorageNotice() {
  if (!useUnsaved()) return null;
  return (
    <div className="compile" role="alert">
      <p><strong>Your latest work is not saved.</strong> This browser's storage is full or blocked. Download your work before you close or reload this page.</p>
      <button onClick={downloadWork}>Download my work</button>
    </div>
  );
}
