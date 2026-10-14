import React, { useEffect } from 'react';
import { Box } from '@mui/material';
import { pushAuditSource } from '../../utils/axiosSetup';
import AttendanceModuleNonTeachingStaff from './AttendanceModuleNonTeaching';
import AttendanceModuleFaculty from './AttendanceModuleFaculty30hrs';
import AttendanceModuleFacultyDesignated from './AttendanceModuleFacultyDesignated';

const DRAWER_MODULES = {
  nonTeaching: {
    Component: AttendanceModuleNonTeachingStaff,
    title: 'Non-Teaching | JO Computation',
  },
  faculty30: {
    Component: AttendanceModuleFaculty,
    title: 'Faculty 30hrs Computation',
  },
  facultyDesignated: {
    Component: AttendanceModuleFacultyDesignated,
    title: 'Designated Computation',
  },
};

const AttendanceComputationDrawer = ({
  drawerKey,
  initialContext,
  saveSignal = 0,
  refreshEpoch = 0,
  onClose,
  onSavedToSummary,
  onOpenHubTool,
  // Page this panel is opened from — named in the audit entries of its views / saves
  auditSource = 'Daily Time Record (Overall)',
}) => {
  // While open, the module's requests (search, Compute and Save) carry X-Audit-Source
  useEffect(() => pushAuditSource(auditSource), [auditSource]);

  const cfg = DRAWER_MODULES[drawerKey];
  if (!cfg) return null;
  const { Component } = cfg;

  return (
    <Box
      sx={{
        flex: 1,
        minHeight: 0,
        minWidth: 0,
        width: '100%',
        height: '100%',
        overflow: 'hidden',
        display: 'flex',
        flexDirection: 'column',
      }}
    >
      <Box
        sx={{
          flex: 1,
          minHeight: 0,
          overflow: 'auto',
          '& > div > div': {
            left: '0 !important',
            transform: 'none !important',
            width: '100% !important',
            maxWidth: '100% !important',
          },
        }}
      >
        <Component
          key={`${drawerKey}-${initialContext?.employeeNumber || ''}-${initialContext?.startDate || ''}-${initialContext?.endDate || ''}-r${refreshEpoch}`}
          embedded
          initialContext={initialContext}
          saveSignal={saveSignal}
          refreshEpoch={refreshEpoch}
          onClose={onClose}
          onSavedToSummary={onSavedToSummary}
          onOpenHubTool={onOpenHubTool}
        />
      </Box>
    </Box>
  );
};

export default AttendanceComputationDrawer;
