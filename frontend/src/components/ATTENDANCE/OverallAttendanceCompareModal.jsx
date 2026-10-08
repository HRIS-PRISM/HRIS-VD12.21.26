import { Fragment, useEffect, useMemo, useState } from 'react';
import {
  Dialog,
  Button,
  Box,
  Typography,
  Tooltip,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
  IconButton,
  ToggleButton,
  ToggleButtonGroup,
} from '@mui/material';
import { alpha } from '@mui/material/styles';
import WarningIcon from '@mui/icons-material/Warning';
import EditNoteOutlinedIcon from '@mui/icons-material/EditNoteOutlined';
import CloseIcon from '@mui/icons-material/Close';
import InfoIcon from '@mui/icons-material/Info';
import CheckCircle from '@mui/icons-material/CheckCircle';
import RadioButtonUnchecked from '@mui/icons-material/RadioButtonUnchecked';
import {
  defaultMergeChoice,
  hmsRoughlyEqual,
} from './overallAttendanceMerge';
import { FILTER_T } from './attendanceFilterLayout';

const T = {
  ...FILTER_T,
  cream: '#FEF9E1',
  rowAlt: '#fafafa',
};

const MODULE_DISPLAY_NAMES = {
  NON_TEACHING: 'Non-Teaching',
  FACULTY_30HRS: 'Faculty 30 Hours',
  DESIGNATED_40HRS: 'Faculty Designated',
};

function moduleDisplayName(code) {
  if (!code) return 'Unknown module';
  const key = String(code).trim().toUpperCase();
  return MODULE_DISPLAY_NAMES[key] || String(code).replace(/_/g, ' ');
}

const COPY = {
  duplicate: {
    title: 'Summary already exists',
    goBack: 'Go back',
    confirm: 'Confirm update',
    showDiffsOnly: 'Conflicts only',
    unlockTooltip: 'Choose which totals to apply first.',
  },
  earnings: {
    title: 'Review summary edit',
    keepAllSaved: 'Revert all to current',
    useAllProposed: 'Apply all your edits',
    useAllTertiary: 'Apply all suggested',
    goBack: 'Cancel',
    confirm: 'Save changes',
    showDiffsOnly: 'Changed fields only',
    unlockTooltip: 'Choose a bulk action first.',
  },
};

function parseFieldLabel(label) {
  const parts = String(label || '').split(' — ');
  if (parts.length >= 2) {
    return { group: parts[0].trim(), metric: parts.slice(1).join(' — ').trim() };
  }
  return { group: 'Other', metric: label };
}

function formatPeriod(savedRow) {
  const sd = savedRow?.startDate;
  const ed = savedRow?.endDate;
  if (!sd || !ed) return 'this period';
  const clip = (d) => String(d).trim().slice(0, 10);
  return `${clip(sd)} to ${clip(ed)}`;
}

function fieldHasDiff(key, savedRow, proposedRecord, tertiaryRecord, hasTertiary) {
  const sv = savedRow?.[key] ?? '00:00:00';
  const pv = proposedRecord?.[key] ?? '00:00:00';
  if (!hmsRoughlyEqual(sv, pv)) return true;
  if (hasTertiary) {
    const tv = tertiaryRecord?.[key] ?? '00:00:00';
    if (!hmsRoughlyEqual(sv, tv)) return true;
  }
  return false;
}

function initialChoice(key, savedRow, proposedRecord, tertiaryRecord) {
  const sv = savedRow?.[key] ?? '00:00:00';
  const pv = proposedRecord?.[key] ?? '00:00:00';
  const tv = tertiaryRecord?.[key];
  return defaultMergeChoice(sv, pv, tv);
}

const headCellSx = {
  py: 0.9,
  px: 1.5,
  bgcolor: `${T.accentFaint} !important`,
  borderBottom: `1px solid ${T.accentBorder}`,
  fontSize: '0.68rem',
  fontWeight: 700,
  letterSpacing: '0.05em',
  textTransform: 'uppercase',
  // !important: the app theme forces MuiTableHead cells to the system text color (white).
  color: `${T.accent} !important`,
};

const OptionCard = ({ selected, title, subtitle, onClick }) => (
  <Box
    role="button"
    tabIndex={0}
    onClick={onClick}
    onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onClick(); } }}
    sx={{
      flex: 1,
      minWidth: 0,
      display: 'flex',
      alignItems: 'center',
      gap: 1.25,
      px: 1.5,
      py: 1.1,
      borderRadius: '10px',
      cursor: 'pointer',
      border: `1.5px solid ${selected ? T.accent : T.accentBorder}`,
      bgcolor: selected ? T.accentFaint : '#fff',
      transition: 'border-color .15s, background-color .15s',
      '&:hover': { borderColor: T.accent },
      '&:focus-visible': { outline: `2px solid ${alpha(T.accent, 0.4)}`, outlineOffset: 2 },
    }}
  >
    {selected
      ? <CheckCircle sx={{ fontSize: 18, color: T.accent, flexShrink: 0 }} />
      : <RadioButtonUnchecked sx={{ fontSize: 18, color: T.faint, flexShrink: 0 }} />}
    <Box sx={{ minWidth: 0 }}>
      <Typography sx={{ fontSize: '0.8rem', fontWeight: 700, color: selected ? T.accent : T.text, lineHeight: 1.3 }}>
        {title}
      </Typography>
      {subtitle ? (
        <Typography sx={{ fontSize: '0.7rem', color: T.muted, lineHeight: 1.35 }}>
          {subtitle}
        </Typography>
      ) : null}
    </Box>
  </Box>
);

/**
 * @param {'duplicate'|'earnings'} [mode]
 * @param {string} [currentModuleType]
 */
export default function OverallAttendanceCompareModal({
  open,
  onClose,
  onConfirm,
  savedRow,
  proposedRecord,
  fields,
  tertiaryRecord = null,
  mode: modeProp,
  currentModuleType = null,
  title: titleProp,
}) {
  const [choices, setChoices] = useState({});
  const [bulkChoice, setBulkChoice] = useState(null);
  const [hasChosen, setHasChosen] = useState(false);
  const [onlyDiffs, setOnlyDiffs] = useState(true);

  const hasTertiary = tertiaryRecord && Object.keys(tertiaryRecord).length > 0;
  const isDuplicate = modeProp === 'duplicate' || (!modeProp && !hasTertiary);
  const mode = isDuplicate ? 'duplicate' : 'earnings';
  const copy = COPY[mode];
  const colCount = hasTertiary ? 4 : 3;
  const saveUnlocked = isDuplicate ? bulkChoice != null : hasChosen;

  const periodLabel = formatPeriod(savedRow);
  const employeeLabel = savedRow?.personID ? String(savedRow.personID) : null;
  const savedModuleName = moduleDisplayName(savedRow?.computation_module_type);
  const currentModuleName = moduleDisplayName(
    currentModuleType || proposedRecord?.computation_module_type,
  );

  useEffect(() => {
    if (!open || !savedRow || !proposedRecord || !fields?.length) return;
    const next = {};
    fields.forEach(({ key }) => {
      next[key] = isDuplicate ? 'saved' : initialChoice(key, savedRow, proposedRecord, tertiaryRecord);
    });
    setChoices(next);
    setBulkChoice(null);
    setHasChosen(false);
    setOnlyDiffs(true);
  }, [open, savedRow, proposedRecord, tertiaryRecord, fields, isDuplicate]);

  const diffCount = useMemo(() => {
    if (!fields?.length) return 0;
    return fields.filter(({ key }) =>
      fieldHasDiff(key, savedRow, proposedRecord, tertiaryRecord, hasTertiary),
    ).length;
  }, [fields, savedRow, proposedRecord, tertiaryRecord, hasTertiary]);

  const visibleFields = useMemo(() => {
    if (!fields?.length) return [];
    if (!onlyDiffs) return fields;
    return fields.filter(({ key }) =>
      fieldHasDiff(key, savedRow, proposedRecord, tertiaryRecord, hasTertiary),
    );
  }, [fields, onlyDiffs, savedRow, proposedRecord, tertiaryRecord, hasTertiary]);

  const groupedRows = useMemo(() => {
    const groups = new Map();
    visibleFields.forEach((field) => {
      const { group, metric } = parseFieldLabel(field.label);
      if (!groups.has(group)) groups.set(group, []);
      groups.get(group).push({ ...field, metric });
    });
    return Array.from(groups.entries());
  }, [visibleFields]);

  const allChoicesSaved = !isDuplicate && fields.length > 0 && fields.every(({ key }) => choices[key] === 'saved');
  const allChoicesProposed = !isDuplicate && fields.length > 0 && fields.every(({ key }) => choices[key] === 'proposed');
  const allChoicesTertiary = hasTertiary && !isDuplicate && fields.length > 0 && fields.every(({ key }) => choices[key] === 'tertiary');

  const handleConfirm = () => {
    if (!saveUnlocked) return;
    const finalChoices = isDuplicate
      ? Object.fromEntries(fields.map(({ key }) => [key, bulkChoice]))
      : choices;
    onConfirm(finalChoices);
  };

  const applyBulkPreset = (which) => {
    if (isDuplicate) {
      setBulkChoice(which);
      return;
    }
    const next = {};
    fields.forEach(({ key }) => { next[key] = which; });
    setChoices(next);
    setHasChosen(true);
  };

  if (!fields?.length) return null;

  const dialogTitle = titleProp || copy.title;
  const savedColTitle = isDuplicate ? `Summary · ${savedModuleName}` : 'Current summary';
  const proposedColTitle = isDuplicate ? `This module · ${currentModuleName}` : 'Your edit';

  const options = isDuplicate
    ? [
      { key: 'saved', title: 'Keep Summary', subtitle: `Keep totals saved from ${savedModuleName}`, selected: bulkChoice === 'saved' },
      { key: 'proposed', title: 'Use this module', subtitle: `Replace with ${currentModuleName} totals`, selected: bulkChoice === 'proposed' },
    ]
    : [
      { key: 'saved', title: copy.keepAllSaved, selected: allChoicesSaved },
      { key: 'proposed', title: copy.useAllProposed, selected: allChoicesProposed },
      ...(hasTertiary ? [{ key: 'tertiary', title: copy.useAllTertiary, selected: allChoicesTertiary }] : []),
    ];

  const HeaderIcon = isDuplicate ? WarningIcon : EditNoteOutlinedIcon;

  const highlightCol = isDuplicate ? bulkChoice : null;

  const valueCellSx = (highlight) => ({
    py: 1,
    px: 1.5,
    borderBottom: `1px solid ${T.divider}`,
    bgcolor: highlight ? T.accentFaint : 'transparent',
    fontVariantNumeric: 'tabular-nums',
    fontSize: '0.82rem',
    fontWeight: highlight ? 800 : 600,
    color: highlight ? T.accent : T.text,
    transition: 'background-color .15s',
  });

  return (
    <Dialog
      open={open}
      onClose={onClose}
      maxWidth="md"
      fullWidth
      sx={{ zIndex: 21000 }}
      PaperProps={{
        sx: {
          maxHeight: 'min(90vh, 720px)',
          display: 'flex',
          flexDirection: 'column',
          borderRadius: '14px',
          overflow: 'hidden',
          boxShadow: `0 24px 48px ${alpha(T.accent, 0.2)}`,
        },
      }}
    >
      {/* Header */}
      <Box sx={{ px: 2.5, py: 2, bgcolor: T.accent, display: 'flex', alignItems: 'flex-start', gap: 1.5, flexShrink: 0 }}>
        <Box sx={{ width: 42, height: 42, borderRadius: '10px', bgcolor: alpha('#fff', 0.14), display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
          <HeaderIcon sx={{ fontSize: 22, color: T.cream }} />
        </Box>
        <Box sx={{ flex: 1, minWidth: 0, pt: 0.15 }}>
          <Typography sx={{ color: T.cream, fontWeight: 800, fontSize: '1rem', lineHeight: 1.2 }}>
            {dialogTitle}
          </Typography>
          <Typography sx={{ color: alpha(T.cream, 0.82), fontSize: '0.74rem', mt: 0.35 }}>
            {isDuplicate
              ? `${periodLabel}${employeeLabel ? ` · Employee ${employeeLabel}` : ''}`
              : `${diffCount} changed field${diffCount === 1 ? '' : 's'}`}
          </Typography>
        </Box>
        <IconButton
          onClick={onClose}
          size="small"
          sx={{ color: alpha(T.cream, 0.9), bgcolor: alpha('#fff', 0.1), '&:hover': { bgcolor: alpha('#fff', 0.18) } }}
        >
          <CloseIcon sx={{ fontSize: 18 }} />
        </IconButton>
      </Box>

      {/* Body */}
      <Box sx={{ px: 2.5, pt: 2, pb: 1.5, flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', gap: 1.5, overflow: 'hidden' }}>
        {isDuplicate ? (
          <Box sx={{ display: 'flex', alignItems: 'flex-start', gap: 1, px: 1.25, py: 1, borderRadius: '8px', bgcolor: T.rowAlt, border: `1px solid ${T.divider}`, flexShrink: 0 }}>
            <InfoIcon sx={{ fontSize: 13, color: T.accentMid, mt: 0.2, flexShrink: 0 }} />
            <Typography sx={{ fontSize: '0.75rem', color: T.muted, lineHeight: 1.55 }}>
              Attendance Summary already has totals for this period from{' '}
              <Box component="strong" sx={{ color: T.accent }}>{savedModuleName}</Box>. Choose which totals to keep.
            </Typography>
          </Box>
        ) : null}

        {/* Toolbar */}
        <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1, flexShrink: 0 }}>
          <Typography sx={{ fontSize: '0.72rem', fontWeight: 700, color: T.accent, letterSpacing: '0.04em', textTransform: 'uppercase' }}>
            {diffCount} {isDuplicate ? `conflict${diffCount === 1 ? '' : 's'}` : `change${diffCount === 1 ? '' : 's'}`}
          </Typography>
          <ToggleButtonGroup
            size="small"
            exclusive
            value={onlyDiffs ? 'diffs' : 'all'}
            onChange={(_, v) => { if (v) setOnlyDiffs(v === 'diffs'); }}
            sx={{
              bgcolor: '#fff',
              '& .MuiToggleButton-root': {
                px: 1.25,
                py: 0.35,
                fontSize: '0.72rem',
                fontWeight: 600,
                textTransform: 'none',
                color: T.muted,
                borderColor: T.accentBorder,
                '&:hover': { bgcolor: T.accentFaint, color: T.accent },
                '&.Mui-selected': {
                  bgcolor: T.accent,
                  color: '#fff',
                  borderColor: T.accent,
                  '&:hover': { bgcolor: T.accentDark },
                },
              },
            }}
          >
            <ToggleButton value="diffs">{copy.showDiffsOnly}</ToggleButton>
            <ToggleButton value="all">All fields</ToggleButton>
          </ToggleButtonGroup>
        </Box>

        {/* Comparison table */}
        <Box sx={{ flex: 1, minHeight: 0, overflow: 'auto', border: `1px solid ${T.accentBorder}`, borderRadius: '10px' }}>
          {visibleFields.length === 0 ? (
            <Box sx={{ px: 3, py: 4, textAlign: 'center' }}>
              <Typography sx={{ fontSize: '0.8rem', color: T.muted }}>
                No conflicting fields.
              </Typography>
            </Box>
          ) : (
            <Table stickyHeader size="small" sx={{ tableLayout: 'fixed' }}>
              <TableHead>
                <TableRow>
                  <TableCell sx={{ ...headCellSx, width: hasTertiary ? '34%' : '40%' }}>Field</TableCell>
                  <TableCell align="center" sx={{ ...headCellSx, ...(highlightCol === 'saved' ? { bgcolor: `${alpha(T.accent, 0.12)} !important` } : {}) }}>
                    {savedColTitle}
                  </TableCell>
                  <TableCell align="center" sx={{ ...headCellSx, ...(highlightCol === 'proposed' ? { bgcolor: `${alpha(T.accent, 0.12)} !important` } : {}) }}>
                    {proposedColTitle}
                  </TableCell>
                  {hasTertiary ? (
                    <TableCell align="center" sx={headCellSx}>Suggested</TableCell>
                  ) : null}
                </TableRow>
              </TableHead>
              <TableBody>
                {groupedRows.map(([groupName, rows]) => (
                  <Fragment key={groupName}>
                    <TableRow>
                      <TableCell colSpan={colCount} sx={{ py: 0.5, px: 1.5, bgcolor: T.rowAlt, borderBottom: `1px solid ${T.divider}` }}>
                        <Typography sx={{ fontSize: '0.64rem', fontWeight: 700, letterSpacing: '0.06em', textTransform: 'uppercase', color: T.faint }}>
                          {groupName}
                        </Typography>
                      </TableCell>
                    </TableRow>
                    {rows.map(({ key, metric }) => {
                      const sv = savedRow?.[key] ?? '—';
                      const pv = proposedRecord?.[key] ?? '—';
                      const tv = hasTertiary ? (tertiaryRecord[key] ?? '—') : null;
                      const isConflict = fieldHasDiff(key, savedRow, proposedRecord, tertiaryRecord, hasTertiary);

                      return (
                        <TableRow key={key} sx={{ boxShadow: isConflict ? `inset 3px 0 0 ${T.accent}` : 'none' }}>
                          <TableCell sx={{ py: 1, px: 1.5, borderBottom: `1px solid ${T.divider}` }}>
                            <Typography sx={{ fontSize: '0.8rem', fontWeight: 600, color: T.text, textTransform: 'capitalize' }}>
                              {metric}
                            </Typography>
                          </TableCell>
                          <TableCell align="center" sx={valueCellSx(highlightCol === 'saved')}>{sv}</TableCell>
                          <TableCell align="center" sx={valueCellSx(highlightCol === 'proposed')}>{pv}</TableCell>
                          {hasTertiary ? <TableCell align="center" sx={valueCellSx(false)}>{tv}</TableCell> : null}
                        </TableRow>
                      );
                    })}
                  </Fragment>
                ))}
              </TableBody>
            </Table>
          )}
        </Box>

        {/* Choice */}
        <Box sx={{ display: 'flex', flexDirection: { xs: 'column', sm: 'row' }, gap: 1, flexShrink: 0 }}>
          {options.map((o) => (
            <OptionCard
              key={o.key}
              selected={o.selected}
              title={o.title}
              subtitle={o.subtitle}
              onClick={() => applyBulkPreset(o.key)}
            />
          ))}
        </Box>
      </Box>

      {/* Footer */}
      <Box sx={{ px: 2.5, py: 1.5, bgcolor: T.accentFaint, borderTop: `1px solid ${T.divider}`, display: 'flex', justifyContent: 'flex-end', gap: 1, flexShrink: 0 }}>
        <Button
          onClick={onClose}
          sx={{ textTransform: 'none', fontWeight: 600, fontSize: '0.82rem', color: T.muted, borderRadius: '8px', px: 2, '&:hover': { bgcolor: alpha(T.accent, 0.06), color: T.accent } }}
        >
          {copy.goBack}
        </Button>
        <Tooltip title={saveUnlocked ? '' : copy.unlockTooltip} placement="top" arrow>
          <span>
            <Button
              variant="contained"
              disableElevation
              disabled={!saveUnlocked}
              onClick={handleConfirm}
              sx={{
                textTransform: 'none',
                fontWeight: 700,
                fontSize: '0.82rem',
                borderRadius: '8px',
                px: 3,
                bgcolor: T.accent,
                '&:hover': { bgcolor: T.accentDark },
                '&.Mui-disabled': { bgcolor: alpha(T.accent, 0.3), color: '#fff' },
              }}
            >
              {copy.confirm}
            </Button>
          </span>
        </Tooltip>
      </Box>
    </Dialog>
  );
}
