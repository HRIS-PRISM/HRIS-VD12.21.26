import React from 'react';
import WarningAmberIcon from '@mui/icons-material/WarningAmber';

/**
 * TemplateInfoBanner
 * A compact "no-print" banner shown above each PDS page.
 * - Active template loaded → nothing is shown (the green "Active Template /
 *   Download Blank Form" bar was removed for all roles)
 * - Yellow → no template activated yet; prompts admin to set one
 *
 * Props:
 *   template        — object from useActiveTemplate (or null)
 *   downloadTemplate — still passed by the PDS pages; no longer used here
 *   loading         — boolean
 */
const TemplateInfoBanner = ({ template, loading }) => {
  if (loading) return null;

  const bannerBase = {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: '8px',
    padding: '10px 20px',
    fontSize: '13px',
    fontFamily: 'Arial, Helvetica, sans-serif',
    borderRadius: '0 0 8px 8px',
    marginBottom: '8px',
  };

  if (!template) {
    return (
      <div
        className="no-print"
        style={{
          ...bannerBase,
          backgroundColor: '#FFF8E1',
          border: '1px solid #FFD54F',
          color: '#5D4037',
        }}
      >
        <span style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
          <WarningAmberIcon style={{ fontSize: '16px', color: '#F9A825' }} />
          <strong>No active PDS template set.</strong>&nbsp;Go to{' '}
          <em>PDS Template Manager</em> to upload and activate a template.
        </span>
      </div>
    );
  }

  // Active template: no banner for any role (hidden on request)
  return null;
};

export default TemplateInfoBanner;