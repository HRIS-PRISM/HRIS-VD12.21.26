import React from 'react';
import { Box, Button, Dialog, Typography } from '@mui/material';
import { WarningAmber } from '@mui/icons-material';

const C = {
  accent: '#6d2323',
  accentDark: '#5a1d1d',
  text: '#1a1a1a',
  muted: '#6b6b6b',
  divider: 'rgba(0,0,0,0.08)',
  warnBg: '#fff9f0',
  warnBorder: '#f5d89a',
  warnText: '#7a5000',
};

/**
 * Shown when "Confirm & Upload" is pressed on an Official Time upload that has
 * discrepancies (see utils/officialTimeUploadDiscrepancies). The user either
 * goes back to review the file or continues the upload.
 */
const UploadDiscrepancyDialog = ({ open, items = [], onCancel, onContinue }) => {
  const groups = items.reduce((acc, item) => {
    (acc[item.group] = acc[item.group] || []).push(item);
    return acc;
  }, {});

  return (
    <Dialog open={open} onClose={onCancel} maxWidth="sm" fullWidth PaperProps={{ sx: { borderRadius: '16px', overflow: 'hidden' } }}>
      <Box sx={{ bgcolor: C.accent, px: 3, py: 2, display: 'flex', alignItems: 'center', gap: 1.5 }}>
        <WarningAmber sx={{ color: '#ffd180', fontSize: 20 }} />
        <Box>
          <Typography sx={{ fontWeight: 700, color: '#fff', fontSize: '0.975rem', lineHeight: 1.25 }}>
            Double-check before uploading
          </Typography>
          <Typography sx={{ color: 'rgba(255,255,255,0.72)', fontSize: '0.78rem', mt: 0.25 }}>
            {items.length} {items.length === 1 ? 'discrepancy' : 'discrepancies'} found in this file
          </Typography>
        </Box>
      </Box>

      <Box sx={{ bgcolor: '#fff', px: 3, pt: 2.5, pb: 1, maxHeight: '60vh', overflowY: 'auto' }}>
        {Object.entries(groups).map(([group, list]) => (
          <Box key={group} sx={{ mb: 2 }}>
            <Typography sx={{ fontSize: '0.68rem', fontWeight: 700, color: C.warnText, textTransform: 'uppercase', letterSpacing: '0.5px', mb: 0.75 }}>
              {group} ({list.length})
            </Typography>
            <Box sx={{ border: `1px solid ${C.warnBorder}`, borderRadius: '10px', overflow: 'hidden' }}>
              {list.map((item, idx) => (
                <Box
                  key={idx}
                  sx={{
                    px: 1.75, py: 0.85,
                    bgcolor: idx % 2 === 0 ? '#fff' : C.warnBg,
                    borderBottom: idx < list.length - 1 ? `0.5px solid ${C.warnBorder}` : 'none',
                  }}
                >
                  {(item.label || item.employeeID) && (
                    <Typography sx={{ fontSize: '0.78rem', fontWeight: 600, color: C.text }}>
                      {[item.employeeID, item.label].filter(Boolean).join(' — ')}
                    </Typography>
                  )}
                  <Typography sx={{ fontSize: '0.76rem', color: C.warnText, mt: 0.2, lineHeight: 1.5 }}>
                    {item.detail}
                  </Typography>
                </Box>
              ))}
            </Box>
          </Box>
        ))}
      </Box>

      <Box sx={{ borderTop: `1px solid ${C.divider}`, bgcolor: '#fafafa', px: 3, py: 2, display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <Button variant="outlined" onClick={onCancel} sx={{ borderColor: '#ccc', color: '#444', fontWeight: 600, textTransform: 'none' }}>
          Go back and review
        </Button>
        <Button
          variant="contained"
          disableElevation
          onClick={onContinue}
          sx={{ bgcolor: C.accent, color: '#fff', fontWeight: 700, textTransform: 'none', '&:hover': { bgcolor: C.accentDark } }}
        >
          Continue upload
        </Button>
      </Box>
    </Dialog>
  );
};

export default UploadDiscrepancyDialog;
