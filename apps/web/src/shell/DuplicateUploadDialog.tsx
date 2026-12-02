/** "This file is already loaded" (CM-09): Replace / Keep both / Cancel, asked before the duplicate is parsed. */
import type { ReactElement } from 'react';
import { Dialog } from '../components/ui';
import { useSession } from '../state/sessionStore';
import { uploadDateTime } from '../lib/datasetLabel';
import { plural } from '../lib/format';

/** The dialog (mounted once in the shell). */
export function DuplicateUploadDialog(): ReactElement {
  const pending = useSession((s) => s.pendingDuplicate);
  const resolve = useSession((s) => s.resolveDuplicate);
  const files = pending?.files ?? [];
  const one = files.length === 1 ? files[0] : undefined;
  return (
    <Dialog
      open={!!pending}
      onOpenChange={(o) => !o && resolve('cancel')}
      size="narrow"
      title={one ? 'This file is already loaded' : 'These files are already loaded'}
      description={
        one
          ? one.copies > 1
            ? `“${one.fileName}” is already loaded ${one.copies} times (last uploaded ${uploadDateTime(one.loadedAt)}).`
            : `“${one.fileName}” is already loaded (uploaded ${uploadDateTime(one.loadedAt)}).`
          : `${plural(files.length, 'file')} in this upload are already loaded.`
      }
      footer={
        <>
          <button type="button" className="btn" onClick={() => resolve('cancel')}>
            Cancel
          </button>
          <button type="button" className="btn" onClick={() => resolve('keep')}>
            Keep both
          </button>
          <button type="button" className="btn primary" onClick={() => resolve('replace')}>
            Replace
          </button>
        </>
      }
    >
      {!one && files.length ? (
        <ul className="small" style={{ margin: '0 0 8px', paddingLeft: 18 }}>
          {files.map((f) => (
            <li key={f.fileName}>
              {f.fileName} <span className="muted">({f.copies > 1 ? `${f.copies} copies, last uploaded` : 'uploaded'} {uploadDateTime(f.loadedAt)})</span>
            </li>
          ))}
        </ul>
      ) : null}
      <p className="small muted" style={{ margin: 0 }}>
        Replace removes {files.some((f) => f.copies > 1) ? 'every loaded copy' : 'the loaded copy'} and reads the file again. Keep both adds a second copy (labelled with its upload time). Cancel skips {one ? 'this file' : 'these files'}
        {pending?.otherFiles ? `; the other ${plural(pending.otherFiles, 'file')} in this upload ${pending.otherFiles === 1 ? 'is' : 'are'} loaded either way` : ''}.
      </p>
    </Dialog>
  );
}
