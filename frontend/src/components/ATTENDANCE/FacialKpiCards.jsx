import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import axios from 'axios';
import { Groups, TaskAlt, Schedule, PersonOff } from '@mui/icons-material';
import API_BASE_URL from '../../apiConfig';
import { useSocket } from '../../contexts/SocketContext';
import { getAuthHeaders } from '../../utils/auth';
import { fetchOfficialTimesBatch } from '../../utils/fetchOfficialTimesBatch';
import { T, CUTOFF_MIN, KpiTile, clockMin, minsLabel, schedMinutes, normalizeEvents, buildPeople } from './FacialLiveBoard';

const REFRESH_MS = 60000;

/**
 * Today's facial-recognition KPIs (Present / On time / Late / Not yet in) as a row of
 * tiles, using the same rules as the Facial Recognition Device page. Renders four
 * flex children, so place it inside a flex row.
 */
export default function FacialKpiCards() {
  const { socket, connected } = useSocket();
  const [events, setEvents] = useState([]);
  const [dateLabel, setDateLabel] = useState('');
  const [rosterUsers, setRosterUsers] = useState([]);
  const [officialTimes, setOfficialTimes] = useState({});
  const fetchedRef = useRef(new Set());

  const fetchRows = useCallback(async () => {
    try {
      const res = await axios.post(`${API_BASE_URL}/attendance/api/facial-live`, {}, getAuthHeaders());
      setEvents(Array.isArray(res.data?.events) ? res.data.events : []);
      setDateLabel(res.data?.date || '');
    } catch (err) {
      console.error('Error fetching facial live detections:', err);
    }
  }, []);

  useEffect(() => {
    fetchRows();
    const timer = setInterval(fetchRows, REFRESH_MS);
    return () => clearInterval(timer);
  }, [fetchRows]);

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

  useEffect(() => {
    let cancelled = false;
    axios
      .get(`${API_BASE_URL}/users`, getAuthHeaders())
      .then((res) => {
        if (cancelled) return;
        const list = Array.isArray(res.data) ? res.data : res.data?.data || [];
        setRosterUsers(
          list
            .map((u) => {
              const employeeNumber = String(u?.employeeNumber ?? '').trim();
              return employeeNumber ? { employeeNumber, name: employeeNumber, status: u.status || 'Default' } : null;
            })
            .filter(Boolean),
        );
      })
      .catch((err) => console.error('Error fetching roster for facial KPIs:', err));
    return () => {
      cancelled = true;
    };
  }, []);

  // Official time-in of everyone detected today decides who is on time
  useEffect(() => {
    if (!dateLabel) return;
    const wanted = [...new Set(events.map((e) => String(e.employeeNumber)))].filter((id) => id && !fetchedRef.current.has(id));
    if (wanted.length === 0) return;
    wanted.forEach((id) => fetchedRef.current.add(id));
    fetchOfficialTimesBatch(wanted, dateLabel, dateLabel, getAuthHeaders)
      .then((map) => setOfficialTimes((prev) => ({ ...prev, ...map })))
      .catch((err) => {
        wanted.forEach((id) => fetchedRef.current.delete(id));
        console.warn('Official times unavailable, using 8:00 AM default:', err?.message || err);
      });
  }, [events, dateLabel]);

  const weekday = dateLabel
    ? new Date(`${dateLabel}T12:00:00+08:00`).toLocaleDateString('en-US', { weekday: 'long', timeZone: 'Asia/Manila' })
    : '';

  const kpi = useMemo(() => {
    const normalized = normalizeEvents(events, {});
    const people = buildPeople(
      normalized,
      (emp) => {
        const official = schedMinutes(officialTimes?.[emp]?.[weekday]?.officialTimeIN);
        return official != null ? { minutes: official, official: true } : { minutes: CUTOFF_MIN, official: false };
      },
      false,
    );
    // Same roster rule as the device page: active employees (everyone if none are), plus anyone detected
    const active = rosterUsers.filter((u) => u.status === 'Active');
    const roster = new Set((active.length ? active : rosterUsers).map((u) => u.employeeNumber));
    normalized.forEach((e) => roster.add(e.employeeNumber));

    const officialCount = people.filter((p) => p.official).length;
    const noScheduleCount = people.length - officialCount;
    const arrivals = people.map((p) => p.arrival).filter((s) => s != null);
    const lateTotal = people.filter((p) => p.isLate).length;
    return {
      present: people.length,
      total: roster.size,
      rate: roster.size ? Math.round((people.length / roster.size) * 100) : 0,
      onTime: people.length - lateTotal,
      late: lateTotal,
      lateMinutes: people.reduce((s, p) => s + p.lateMin, 0),
      notIn: Math.max(0, roster.size - people.length),
      basis:
        people.length === 0 || noScheduleCount === 0
          ? 'by official time-in'
          : officialCount === 0
            ? 'by 8:00 AM (no schedules found)'
            : `by official time-in · ${noScheduleCount} on 8:00 AM default`,
      avgArrival: arrivals.length ? clockMin(arrivals.reduce((s, v) => s + v, 0) / arrivals.length) : '—',
    };
  }, [events, rosterUsers, officialTimes, weekday]);

  const pct = (n) => (kpi.present ? (n / kpi.present) * 100 : 0);

  return (
    <>
      <KpiTile icon={<Groups />} label="Present today" accent={T.accent} value={kpi.present} total={kpi.total} sub={`${kpi.rate}% attendance rate`} progress={kpi.rate} />
      <KpiTile icon={<TaskAlt />} label="On time" accent={T.green} value={kpi.onTime} sub={`${kpi.basis} · avg arrival ${kpi.avgArrival}`} progress={pct(kpi.onTime)} />
      <KpiTile icon={<Schedule />} label="Late" accent={T.red} valueColor={T.red} value={kpi.late} sub={`${minsLabel(kpi.lateMinutes)} total late`} progress={pct(kpi.late)} />
      <KpiTile icon={<PersonOff />} label="Not yet in" accent={T.muted} value={kpi.notIn} sub="No detection today" progress={kpi.total ? (kpi.notIn / kpi.total) * 100 : 0} />
    </>
  );
}
