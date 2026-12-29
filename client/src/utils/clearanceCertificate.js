/**
 * Opens a branded, print-ready Employee IT No-Dues / Clearance Certificate (Save as PDF via browser print dialog).
 */
export function printEmployeeClearanceCertificate({ employee, assets = [], returnedHistory = [], issuedBy = 'IT Administrator' }) {
  if (!employee) return;
  const win = window.open('', '_blank', 'width=880,height=720');
  if (!win) return;

  const activeAssets = assets.filter((a) => !['Available', 'Retired', 'Disposed'].includes(a.status));
  const isCleared = activeAssets.length === 0;
  const certNo = `NDC-${(employee.site || 'BGD').slice(0, 3).toUpperCase()}-${new Date().getFullYear()}-${String(Date.now()).slice(-5)}`;
  const today = new Date().toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });

  const activeRows = activeAssets
    .map(
      (a, idx) => `
      <tr>
        <td>${idx + 1}</td>
        <td><strong>${a.assetNo || '-'}</strong></td>
        <td>${a.sr || '-'}</td>
        <td>${a.make || ''} ${a.model || ''} (${a.deviceType || 'Hardware'})</td>
        <td><span class="pill-warn">${a.status}</span></td>
      </tr>`
    )
    .join('');

  const returnedRows = (returnedHistory || [])
    .slice(0, 15)
    .map(
      (h, idx) => `
      <tr>
        <td>${idx + 1}</td>
        <td><strong>${h.assetNo || '-'}</strong></td>
        <td>${h.make || ''} ${h.model || ''}</td>
        <td>${h.action || 'Returned'}</td>
        <td>${h.date ? new Date(h.date).toLocaleDateString('en-IN') : '-'}</td>
      </tr>`
    )
    .join('');

  win.document.write(`
    <!doctype html>
    <html>
      <head>
        <title>IT No-Dues Certificate — ${employee.name}</title>
        <style>
          body { font-family: 'Segoe UI', Arial, sans-serif; color: #0f172a; margin: 32px; line-height: 1.45; }
          .top { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 3px solid #0f172a; padding-bottom: 14px; margin-bottom: 20px; }
          .brand { font-size: 20px; font-weight: 800; letter-spacing: 0.02em; }
          .sub { font-size: 12px; color: #475569; }
          .cert-id { font-family: monospace; font-size: 12px; font-weight: 700; padding: 6px 10px; background: #f1f5f9; border: 1px solid #cbd5e1; border-radius: 6px; }
          .status-banner { padding: 12px 16px; border-radius: 8px; margin-bottom: 18px; font-weight: 700; font-size: 14px; }
          .cleared { background: #ecfdf5; border: 1px solid #6ee7b7; color: #065f46; }
          .pending { background: #fef2f2; border: 1px solid #fca5a5; color: #991b1b; }
          .grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 12px 14px; margin-bottom: 20px; font-size: 12.5px; }
          .grid label { display: block; font-size: 10.5px; text-transform: uppercase; color: #64748b; }
          h3 { font-size: 13px; margin: 16px 0 8px; text-transform: uppercase; letter-spacing: 0.04em; color: #334155; }
          table { width: 100%; border-collapse: collapse; font-size: 12px; margin-bottom: 16px; }
          th, td { border: 1px solid #cbd5e1; padding: 7px 9px; text-align: left; }
          th { background: #f1f5f9; }
          .pill-warn { background: #fef3c7; color: #92400e; padding: 2px 7px; border-radius: 4px; font-weight: 700; font-size: 11px; }
          .sigs { display: grid; grid-template-columns: repeat(3, 1fr); gap: 28px; margin-top: 56px; }
          .sig { border-top: 1px solid #334155; padding-top: 6px; text-align: center; font-size: 12px; color: #334155; }
        </style>
      </head>
      <body>
        <div class="top">
          <div>
            <div class="brand">VITROMED HEALTHCARE — IT NO-DUES CERTIFICATE</div>
            <div class="sub">Employee Hardware & Asset Clearance Record • Issued ${today}</div>
          </div>
          <div class="cert-id">${certNo}</div>
        </div>

        <div class="status-banner ${isCleared ? 'cleared' : 'pending'}">
          ${
            isCleared
              ? '✓ CLEARED — No IT hardware or company assets are currently pending return.'
              : `⚠ CLEARANCE PENDING — ${activeAssets.length} active IT asset(s) must be returned before final settlement.`
          }
        </div>

        <div class="grid">
          <div><label>Employee Name</label><strong>${employee.name || '-'}</strong></div>
          <div><label>Employee ID</label><strong>${employee.employeeId || '-'}</strong></div>
          <div><label>Plant / Entity</label><strong>${employee.site || 'Baisgodam'} (${employee.location || 'Vitromed'})</strong></div>
          <div><label>Department</label><strong>${employee.department || '-'}</strong></div>
          <div><label>Designation</label><strong>${employee.designation || '-'}</strong></div>
          <div><label>Status</label><strong>${employee.status || 'Active'}</strong></div>
        </div>

        ${
          activeAssets.length > 0
            ? `<h3>Pending Assets to Return (${activeAssets.length})</h3>
               <table>
                 <tr><th>#</th><th>Asset Tag</th><th>Serial No.</th><th>Device</th><th>Status</th></tr>
                 ${activeRows}
               </table>`
            : ''
        }

        ${
          returnedRows
            ? `<h3>Asset Return / Custody History</h3>
               <table>
                 <tr><th>#</th><th>Asset Tag</th><th>Device</th><th>Action</th><th>Date</th></tr>
                 ${returnedRows}
               </table>`
            : ''
        }

        <p style="font-size:11.5px;color:#475569;margin-top:20px;">
          This certificate confirms the IT asset custody status of the above employee as of ${today}.
          Issued by <strong>${issuedBy}</strong> via AssetFlow ITAM.
        </p>

        <div class="sigs">
          <div class="sig">Employee Signature</div>
          <div class="sig">IT Department (${employee.site || 'Baisgodam'})</div>
          <div class="sig">HR / Admin Sign-off</div>
        </div>

        <script>window.onload = function(){ window.print(); };</script>
      </body>
    </html>
  `);
  win.document.close();
}
