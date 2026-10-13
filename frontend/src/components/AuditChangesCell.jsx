import { useState } from 'react';
import { Box, ButtonBase, Typography } from '@mui/material';

const C = {
  text: '#1a1a1a',
  muted: '#6b6b6b',
  faint: '#a0a0a0',
  accent: '#6d2323',
};

const COLLAPSED_COUNT = 4;

const Value = ({ value, strike }) =>
  value == null ? (
    <Box component="span" sx={{ color: C.faint, fontStyle: 'italic' }}>
      empty
    </Box>
  ) : (
    <Box
      component="span"
      sx={
        strike
          ? { color: C.muted, textDecoration: 'line-through' }
          : { color: C.text, fontWeight: 700 }
      }
    >
      {value}
    </Box>
  );

/**
 * Audit "Changes" column: before → after per field. A value sent without a known
 * previous value (system-wide request capture) shows as "submitted".
 * Long lists expand in place so every change stays readable.
 */
const AuditChangesCell = ({ changes }) => {
  const [expanded, setExpanded] = useState(false);

  if (!changes?.length) {
    return <Typography sx={{ fontSize: '0.75rem', color: C.faint }}>—</Typography>;
  }

  const visible = expanded ? changes : changes.slice(0, COLLAPSED_COUNT);
  const hidden = changes.length - visible.length;

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.6 }}>
      {visible.map((c, i) => (
        <Box key={i} sx={{ lineHeight: 1.25 }}>
          <Typography
            sx={{ fontSize: '0.65rem', color: C.muted, fontWeight: 600, lineHeight: 1.2 }}
          >
            {c.date ? `${c.date} · ` : ''}
            {c.field}
          </Typography>
          <Typography sx={{ fontSize: '0.75rem', lineHeight: 1.3, wordBreak: 'break-word' }}>
            {c.submitted ? (
              <>
                <Value value={c.after} />
                <Box component="span" sx={{ color: C.faint, ml: 0.6, fontSize: '0.65rem' }}>
                  submitted
                </Box>
              </>
            ) : (
              <>
                <Value value={c.before} strike />
                <Box component="span" sx={{ color: C.faint, mx: 0.5 }}>
                  →
                </Box>
                <Value value={c.after} />
              </>
            )}
          </Typography>
        </Box>
      ))}
      {changes.length > COLLAPSED_COUNT ? (
        <ButtonBase
          onClick={() => setExpanded((v) => !v)}
          sx={{
            alignSelf: 'flex-start',
            fontSize: '0.68rem',
            fontWeight: 700,
            color: C.accent,
            borderRadius: 1,
            px: 0.5,
            ml: -0.5,
          }}
        >
          {expanded ? 'Show less' : `Show all ${changes.length} (+${hidden})`}
        </ButtonBase>
      ) : null}
    </Box>
  );
};

export default AuditChangesCell;
