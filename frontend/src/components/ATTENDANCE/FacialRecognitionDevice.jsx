import React, { useCallback, useEffect, useRef, useState } from 'react';
import axios from 'axios';
import { useNavigate } from 'react-router-dom';
import { Box, Typography, Button, IconButton, Tooltip, alpha } from '@mui/material';
import {
  Refresh,
  ArrowBack,
  Download,
  Face as FaceIcon,
  Sensors,
} from '@mui/icons-material';
import API_BASE_URL from '../../apiConfig';
import { useSocket } from '../../contexts/SocketContext';
import usePageAccess from '../../hooks/usePageAccess';
import AccessDenied from '../AccessDenied';
import { getAuthHeaders } from '../../utils/auth';
import { fetchOfficialTimesBatch } from '../../utils/fetchOfficialTimesBatch';
import { ATTENDANCE_COMPACT_PAGE_SX } from './attendanceFilterLayout';
import FacialLiveBoard from './FacialLiveBoard';

const ACCENT = '#6d2323';
const ACCENT_MID = '#8B4545';
const REFRESH_MS = 60000;
const NEW_ROW_MS = 8000;
const TOAST_MS = 4500;

const PUNCH_LABEL = { 1: 'Time In', 2: 'Break Out', 3: 'Break In', 4: 'Time Out', 5: 'Special Time In', 6: 'Special Time Out' };
const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** Current month and the 11 before it, as { value: 'YYYY-MM', label: 'October 2026' }. */
const buildMonthOptions = () => {
  const now = new Date(Date.now() + 8 * 3600 * 1000);
  let y = now.getUTCFullYear();
  let m = now.getUTCMonth();
  const out = [];
  for (let i = 0; i < 12; i += 1) {
    out.push({ value: `${y}-${String(m + 1).padStart(2, '0')}`, label: `${MONTH_NAMES[m]} ${y}` });
    m -= 1;
    if (m < 0) {
      m = 11;
      y -= 1;
    }
  }
  return out;
};
const MONTH_OPTIONS = buildMonthOptions();

const weekdayOf = (ymd) =>
  ymd ? new Date(`${ymd}T12:00:00+08:00`).toLocaleDateString('en-US', { weekday: 'long', timeZone: 'Asia/Manila' }) : '';

const eventKey = (e) => `${e.employeeNumber}-${e.state}-${e.ms}`;

const headerBtnSx = {
  textTransform: 'none',
  fontWeight: 600,
  fontSize: '0.78rem',
  borderRadius: '8px',
  color: ACCENT,
  borderColor: 'rgba(109,35,35,0.14)',
  bgcolor: '#fff',
  '&:hover': { borderColor: ACCENT, bgcolor: 'rgba(109,35,35,0.06)' },
};

export default function FacialRecognitionDevice() {
  const navigate = useNavigate();
  const { socket, connected } = useSocket();
  const { hasAccess, loading: accessLoading } = usePageAccess('view-attendance');
  const boardRef = useRef(null);
  const [events, setEvents] = useState([]);
  const [month, setMonth] = useState('');
  const [monthEvents, setMonthEvents] = useState([]);
  const [officialTimes, setOfficialTimes] = useState({});
  const officialFetchedRef = useRef(new Set());
  const [monthOfficialTimes, setMonthOfficialTimes] = useState({}); // { "YYYY-MM": { emp: { Weekday: schedule } } }
  const monthOfficialFetchedRef = useRef(new Set());
  const monthRef = useRef('');
  const [dateLabel, setDateLabel] = useState('');
  const [loading, setLoading] = useState(false);
  const [newKeys, setNewKeys] = useState(() => new Set());
  const [toast, setToast] = useState(null);
  const seenKeysRef = useRef(null);
  const toastTimerRef = useRef(null);
  const [rosterUsers, setRosterUsers] = useState([]);
  const [departmentMap, setDepartmentMap] = useState({});
  const [departmentList, setDepartmentList] = useState([]);

  const fetchRows = useCallback(async () => {
    setLoading(true);
    try {
      const res = await axios.post(
        `${API_BASE_URL}/attendance/api/facial-live`,
        {},
        getAuthHeaders(),
      );
      const list = Array.isArray(res.data?.events) ? res.data.events : [];
      setEvents(list);
      setDateLabel(res.data?.date || '');
      if (monthRef.current) fetchMonth();

      // Anything not seen on the previous load is a fresh detection
      const seen = seenKeysRef.current;
      const fresh = seen ? list.filter((e) => !seen.has(eventKey(e))) : [];
      seenKeysRef.current = new Set(list.map(eventKey));
      if (fresh.length > 0) {
        const newest = fresh.reduce((best, e) => (e.ms > best.ms ? e : best), fresh[0]);
        setToast(`${newest.fullName} · ${PUNCH_LABEL[newest.state] || 'Detection'} · ${String(newest.time).replace(/^0/, '')}`);
        clearTimeout(toastTimerRef.current);
        toastTimerRef.current = setTimeout(() => setToast(null), TOAST_MS);
        const keys = fresh.map(eventKey);
        setNewKeys((prev) => new Set([...prev, ...keys]));
        setTimeout(() => {
          setNewKeys((prev) => {
            const next = new Set(prev);
            keys.forEach((k) => next.delete(k));
            return next;
          });
        }, NEW_ROW_MS);
      }
    } catch (err) {
      console.error('Error fetching facial live detections:', err);
    } finally {
      setLoading(false);
    }
  }, []);

  const fetchMonth = useCallback(async () => {
    const m = monthRef.current;
    if (!m) {
      setMonthEvents([]);
      return;
    }
    try {
      const res = await axios.post(`${API_BASE_URL}/attendance/api/facial-live`, { month: m }, getAuthHeaders());
      if (monthRef.current === m) setMonthEvents(Array.isArray(res.data?.events) ? res.data.events : []);
    } catch (err) {
      console.error('Error fetching monthly facial detections:', err);
    }
  }, []);

  const handleMonthChange = useCallback(
    (value) => {
      monthRef.current = value;
      setMonth(value);
      setMonthEvents([]);
      fetchMonth();
    },
    [fetchMonth],
  );

  // Official time-in of everyone detected today decides who is on time
  useEffect(() => {
    if (!dateLabel || (events.length === 0 && rosterUsers.length === 0)) return;
    // Detected employees plus the whole roster, so the "No Official Time" tab can list who has no schedule
    const wanted = [
      ...new Set([
        ...events.map((e) => String(e.employeeNumber)),
        ...rosterUsers.map((u) => String(u.employeeNumber)),
      ]),
    ].filter((id) => id && !officialFetchedRef.current.has(id));
    if (wanted.length === 0) return;
    wanted.forEach((id) => officialFetchedRef.current.add(id));
    fetchOfficialTimesBatch(wanted, dateLabel, dateLabel, getAuthHeaders)
      .then((map) => setOfficialTimes((prev) => ({ ...prev, ...map })))
      .catch((err) => {
        wanted.forEach((id) => officialFetchedRef.current.delete(id));
        console.warn('Official times unavailable, using 8:00 AM default:', err?.message || err);
      });
  }, [events, rosterUsers, dateLabel]);

  // Official time-in of everyone detected in the selected month decides who is late each day
  useEffect(() => {
    if (!month || monthEvents.length === 0) return;
    const [y, m] = month.split('-').map(Number);
    if (!y || !m) return;
    const start = `${month}-01`;
    const end = `${month}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, '0')}`;
    const wanted = [...new Set(monthEvents.map((e) => String(e.employeeNumber)))].filter((id) => !monthOfficialFetchedRef.current.has(`${month}|${id}`));
    if (wanted.length === 0) return;
    wanted.forEach((id) => monthOfficialFetchedRef.current.add(`${month}|${id}`));
    fetchOfficialTimesBatch(wanted, start, end, getAuthHeaders)
      .then((map) => setMonthOfficialTimes((prev) => ({ ...prev, [month]: { ...(prev[month] || {}), ...map } })))
      .catch((err) => {
        wanted.forEach((id) => monthOfficialFetchedRef.current.delete(`${month}|${id}`));
        console.warn('Monthly official times unavailable, using 8:00 AM default:', err?.message || err);
      });
  }, [month, monthEvents]);

  // Roster + department assignments (for "Not yet in" and department coverage)
  useEffect(() => {
    if (accessLoading || hasAccess === false) return undefined;
    let cancelled = false;
    (async () => {
      const [usersRes, assignRes, deptRes] = await Promise.allSettled([
        axios.get(`${API_BASE_URL}/users`, getAuthHeaders()),
        axios.get(`${API_BASE_URL}/api/department-assignment`, getAuthHeaders()),
        axios.get(`${API_BASE_URL}/api/department-table`, getAuthHeaders()),
      ]);
      if (cancelled) return;
      if (usersRes.status === 'fulfilled') {
        const list = Array.isArray(usersRes.value.data)
          ? usersRes.value.data
          : usersRes.value.data?.data || [];
        setRosterUsers(
          list
            .map((u) => {
              const employeeNumber = String(u?.employeeNumber ?? '').trim();
              if (!employeeNumber) return null;
              return {
                employeeNumber,
                // "LASTNAME, FirstName Ext, MiddleName"
                name: [
                  String(u.lastName || '').trim().toUpperCase(),
                  [u.firstName, u.nameExtension].map((x) => String(x || '').trim()).filter(Boolean).join(' '),
                  String(u.middleName || '').trim(),
                ]
                  .filter(Boolean)
                  .join(', '),
                status: u.status || 'Default',
              };
            })
            .filter(Boolean),
        );
      }
      if (deptRes.status === 'fulfilled') {
        setDepartmentList(
          (Array.isArray(deptRes.value.data) ? deptRes.value.data : [])
            .filter((d) => d?.code)
            .map((d) => ({ code: String(d.code), description: d.description || '' })),
        );
      }
      if (assignRes.status === 'fulfilled') {
        const map = {};
        (Array.isArray(assignRes.value.data) ? assignRes.value.data : []).forEach((a) => {
          if (a?.employeeNumber) map[String(a.employeeNumber)] = a.code || '';
        });
        setDepartmentMap(map);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [accessLoading, hasAccess]);

  // Auto-refresh: initial load + interval
  useEffect(() => {
    if (accessLoading || hasAccess === false) return undefined;
    fetchRows();
    const timer = setInterval(fetchRows, REFRESH_MS);
    return () => clearInterval(timer);
  }, [accessLoading, hasAccess, fetchRows]);

  // ...and whenever the device pushes a new punch
  useEffect(() => {
    if (!socket || !connected) return undefined;
    let debounce = null;
    const onChanged = () => {
      clearTimeout(debounce);
      debounce = setTimeout(fetchRows, 600);
    };
    socket.on('attendanceRecordInfoInserted', onChanged);
    return () => {
      clearTimeout(debounce);
      socket.off('attendanceRecordInfoInserted', onChanged);
    };
  }, [socket, connected, fetchRows]);

  if (accessLoading) return null;
  if (hasAccess === false) {
    return (
      <AccessDenied
        title="Access Denied"
        message="You do not have permission to access the Facial Recognition Device page."
        returnPath="/admin-home"
        returnButtonText="Return to Home"
      />
    );
  }

  return (
    <Box sx={{ ...ATTENDANCE_COMPACT_PAGE_SX, pb: 10, '&, & *': { fontFamily: '"Poppins", sans-serif' } }}>
      {/* Page header */}
      <Box
        sx={{
          mb: 2,
          borderRadius: '16px',
          border: '0.5px solid rgba(109,35,35,0.25)',
          boxShadow: ['0 1px 2px rgba(15,23,42,0.04)', '0 4px 12px rgba(15,23,42,0.06)', '0 14px 28px rgba(15,23,42,0.07)'].join(', '),
          px: 3.5,
          py: 1.75,
          background: 'linear-gradient(135deg,#fdf5f5 0%,#f0dede 100%)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 2,
          flexWrap: 'wrap',
          position: 'relative',
          overflow: 'hidden',
        }}
      >
        <Box sx={{ position: 'absolute', top: -50, right: -50, width: 200, height: 200, borderRadius: '50%', background: 'radial-gradient(circle,rgba(109,35,35,0.10) 0%,transparent 70%)' }} />
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 3, position: 'relative', zIndex: 1 }}>
          <FaceIcon sx={{ fontSize: 30, color: ACCENT }} />
          <Box>
            <Typography sx={{ fontSize: '1.1rem', fontWeight: 900, color: ACCENT, lineHeight: 1.2, mb: 0.2 }}>
              Facial Recognition Device
            </Typography>
            <Typography sx={{ fontSize: '0.74rem', color: ACCENT_MID, fontWeight: 700, opacity: 0.9 }}>
              Administrative Panel • Real-time attendance from the biometric device
            </Typography>
          </Box>
        </Box>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.25, position: 'relative', zIndex: 1 }}>
          <Button size="small" variant="outlined" startIcon={<ArrowBack sx={{ fontSize: '15px !important' }} />} onClick={() => navigate('/admin-home')} sx={headerBtnSx}>
            Dashboard
          </Button>
          <Button
            size="small"
            variant="outlined"
            startIcon={<Download sx={{ fontSize: '15px !important' }} />}
            onClick={() => boardRef.current?.exportReport()}
            disabled={loading || (events.length === 0 && rosterUsers.length === 0)}
            sx={headerBtnSx}
          >
            Export CSV
          </Button>
          <Box sx={{ px: 2, py: 0.6, borderRadius: 5, bgcolor: alpha('#4caf50', 0.12), border: '1px solid rgba(76,175,80,0.25)' }}>
            <Typography sx={{ fontSize: '0.72rem', color: '#2e7d32', fontWeight: 700, display: 'flex', alignItems: 'center', gap: 0.75 }}>
              <Box component="span" sx={{ width: 6, height: 6, borderRadius: '50%', bgcolor: '#4caf50' }} /> Auto-refresh
            </Typography>
          </Box>
          <Tooltip title="Refresh">
            <span>
              <IconButton onClick={fetchRows} disabled={loading} sx={{ bgcolor: alpha(ACCENT, 0.08), color: ACCENT, width: 36, height: 36, '&:hover': { bgcolor: alpha(ACCENT, 0.15) } }}>
                <Refresh sx={{ fontSize: 18 }} />
              </IconButton>
            </span>
          </Tooltip>
        </Box>
      </Box>

      <FacialLiveBoard
        ref={boardRef}
        events={events}
        monthEvents={monthEvents}
        month={month}
        monthOptions={MONTH_OPTIONS}
        onMonthChange={handleMonthChange}
        officialTimes={officialTimes}
        monthOfficialTimes={monthOfficialTimes[month] || {}}
        weekday={weekdayOf(dateLabel)}
        loading={loading}
        rosterUsers={rosterUsers}
        departmentMap={departmentMap}
        departmentList={departmentList}
        newKeys={newKeys}
        dateLabel={dateLabel}
      />

      {toast && (
        <Box
          sx={{
            position: 'fixed',
            left: '50%',
            bottom: 28,
            transform: 'translateX(-50%)',
            zIndex: 1400,
            display: 'flex',
            alignItems: 'center',
            gap: 1.25,
            px: 2.5,
            py: 1.25,
            borderRadius: '10px',
            bgcolor: '#2b1414',
            color: '#fff',
            fontSize: '0.8rem',
            fontWeight: 600,
            boxShadow: '0 6px 24px rgba(0,0,0,0.3)',
            pointerEvents: 'none',
          }}
        >
          <Sensors sx={{ fontSize: 16, color: '#66bb6a' }} />
          {toast}
        </Box>
      )}
    </Box>
  );
}
