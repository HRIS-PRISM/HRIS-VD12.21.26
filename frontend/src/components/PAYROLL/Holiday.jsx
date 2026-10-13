import API_BASE_URL from "../../apiConfig";
import RichTextEditor, { RichTextView } from "../shared/RichTextEditor";
import { richTextToPlain } from "../../utils/richText";
import React, { useState, useEffect, useMemo } from "react";
import axios from "axios";
import {
  Button, TextField, Table, TableBody, TableCell,
  TableHead, TableRow, Container, Box, Typography,
  Dialog, DialogTitle, DialogContent, DialogActions,
  MenuItem, Alert, Card, CardContent, CardHeader, Avatar,
  Fade, Backdrop, CircularProgress, Chip, Tooltip,
  IconButton, styled, alpha, Breadcrumbs, Link,
  Grid, InputAdornment, FormHelperText, Paper,
  FormControl, InputLabel, Select,
} from "@mui/material";
import {
  Add as AddIcon, Edit as EditIcon, Delete as DeleteIcon,
  Save as SaveIcon, Cancel as CancelIcon, Cancel,
  Event as EventIcon, Reorder as ReorderIcon,
  Search as SearchIcon, Close as CloseIcon, Home,
  FilterList, Refresh, CheckCircle, Error, Info, Warning,
  Image as ImageIcon
} from "@mui/icons-material";
import usePageAccess from '../../hooks/usePageAccess';
import AccessDenied from '../AccessDenied';
import SuccessfulOverlay from '../SuccessfulOverlay';
import LoadingOverlay from '../LoadingOverlay';
import usePayrollRealtimeRefresh from '../../hooks/usePayrollRealtimeRefresh';
import { useSystemSettings } from '../../hooks/useSystemSettings';
import { BRANCHES, branchLabel, normalizeBranchCode } from '../../constants/branches';
import CwsScopeCheckboxes from '../shared/CwsScopeCheckboxes';
import { formatSuspensionEffectiveTime } from '../../utils/dtrFormatHelpers';
import {
  CWS_DEFAULT_HOLIDAY_SCOPE,
  parseCwsScope,
  serializeCwsScope,
  cwsScopeLabel,
} from '../../utils/compressedWeekAdjustment';

// Get auth headers function
const getAuthHeaders = () => {
  const token = localStorage.getItem('token');
  return {
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
  };
};

const Holiday = () => {
  const [data, setData] = useState([]);
  const [newHoliday, setNewHoliday] = useState({
    title: "",
    about: "",
    date_start: "",
    date_end: "",
    status: "Active",
    branch: "all",
    image: null,
    cws_scope: [...CWS_DEFAULT_HOLIDAY_SCOPE],
    holiday_type: "whole_day",
    effective_time: "",
  });

  const [editingId, setEditingId] = useState(null);
  const [editForm, setEditForm] = useState({});
  const [openEditModal, setOpenEditModal] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [error, setError] = useState("");
  const [successOpen, setSuccessOpen] = useState(false);
  const [successAction, setSuccessAction] = useState("");
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  
  // Delete confirmation dialog states
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [deleteItemId, setDeleteItemId] = useState(null);
  const [deleteItemTitle, setDeleteItemTitle] = useState("");
  const [isEditingHoliday, setIsEditingHoliday] = useState(false);

  const statusOptions = ["Active", "Inactive"];

  // Use system settings (aligned with College.jsx layout theme)
  const { settings } = useSystemSettings();
  const primaryColor = settings?.accentColor || '#FEF9E1';
  const secondaryColor = settings?.backgroundColor || '#FFF8E7';
  const accentColor = settings?.primaryColor || '#6d2323';
  const accentDark = settings?.secondaryColor || settings?.hoverColor || '#8B3333';
  const grayColor = settings?.textSecondaryColor || '#6c757d';

  //ACCESSING
  // Dynamic page access control using component identifier
  // The identifier 'holiday' should match the component_identifier in the pages table
  const {
    hasAccess,
    loading: accessLoading,
    error: accessError,
  } = usePageAccess('holiday');
  // ACCESSING END
  
  // Memoize styled components to prevent recreation on every render
  const GlassCard = useMemo(() => styled(Card)(({ theme }) => ({
    borderRadius: 20,
    background: `${settings?.accentColor || '#FEF9E1'}F2`,
    backdropFilter: "blur(10px)",
    boxShadow: `0 8px 40px ${settings?.primaryColor || '#894444'}14`,
    border: `1px solid ${settings?.primaryColor || '#894444'}1A`,
    overflow: "hidden",
    transition: "all 0.3s cubic-bezier(0.4, 0, 0.2, 1)",
    "&:hover": {
      boxShadow: `0 12px 48px ${settings?.primaryColor || '#894444'}26`,
      transform: "translateY(-4px)",
    },
  })), [settings]);

  const ProfessionalButton = useMemo(() => styled(Button)(({ theme, variant }) => ({
    borderRadius: 12,
    fontWeight: 600,
    padding: "12px 24px",
    transition: "all 0.3s cubic-bezier(0.4, 0, 0.2, 1)",
    textTransform: "none",
    fontSize: "0.95rem",
    letterSpacing: "0.025em",
    boxShadow: variant === "contained" ? `0 4px 14px ${settings?.primaryColor || '#894444'}40` : "none",
    "&:hover": {
      transform: "translateY(-2px)",
      boxShadow: variant === "contained" ? `0 6px 20px ${settings?.primaryColor || '#894444'}59` : "none",
    },
    "&:active": {
      transform: "translateY(0)",
    },
  })), [settings]);

  const ModernTextField = useMemo(() => styled(TextField)(({ theme }) => ({
    "& .MuiOutlinedInput-root": {
      borderRadius: 12,
      transition: "all 0.3s cubic-bezier(0.4, 0, 0.2, 1)",
      backgroundColor: "rgba(255, 255, 255, 0.8)",
      "&:hover": {
        transform: "translateY(-1px)",
        backgroundColor: "rgba(255, 255, 255, 0.95)",
      },
      "&.Mui-focused": {
        transform: "translateY(-1px)",
        boxShadow: `0 4px 20px ${settings?.primaryColor || '#894444'}40`,
        backgroundColor: "rgba(255, 255, 255, 1)",
      },
    },
    "& .MuiInputLabel-root": {
      fontWeight: 500,
    },
  })), [settings]);

  const PremiumTableContainer = useMemo(() => styled(Paper)(({ theme }) => ({
    borderRadius: 16,
    overflow: "hidden",
    boxShadow: `0 4px 24px ${settings?.primaryColor || '#894444'}0F`,
    border: `1px solid ${settings?.primaryColor || '#894444'}14`,
    background: "rgba(255, 255, 255, 0.9)",
    width: "100%",
  })), [settings]);

  const PremiumTableCell = useMemo(() => styled(TableCell)(({ theme, isHeader = false }) => ({
    fontWeight: isHeader ? 600 : 500,
    padding: "18px 20px",
    borderBottom: isHeader
      ? `2px solid ${settings?.primaryColor || '#894444'}4D`
      : `1px solid ${settings?.primaryColor || '#894444'}0F`,
    fontSize: "0.95rem",
    letterSpacing: "0.025em",
  })), [settings]);

  const filteredData = data.filter(
    (item) =>
      (item.title || item.description || "").toLowerCase().includes(searchQuery.toLowerCase()) ||
      richTextToPlain(item.about).toLowerCase().includes(searchQuery.toLowerCase()) ||
      (item.status || "").toLowerCase().includes(searchQuery.toLowerCase())
  );

  useEffect(() => {
    fetchHoliday();
  }, []);

  const fetchHoliday = async () => {
    try {
      setLoading(true);
      setRefreshing(true);
      const response = await axios.get(`${API_BASE_URL}/holiday`, getAuthHeaders());
      setData(response.data);
      
      setTimeout(() => {
        setLoading(false);
        setRefreshing(false);
        
        if (refreshing && data.length > 0) {
          setSuccessAction("create");
          setSuccessOpen(true);
        }
      }, 1000);
    } catch (err) {
      console.error("Error fetching holiday data", err.message);
      setLoading(false);
      setRefreshing(false);
      setError("Failed to fetch holiday data");
    }
  };

  usePayrollRealtimeRefresh(() => {
    fetchHoliday();
  });

  const handleNewChange = (e) => {
    const { name, value, files } = e.target;
    if (name === "image") {
      setNewHoliday({ ...newHoliday, image: files ? files[0] : null });
    } else {
      setNewHoliday({ ...newHoliday, [name]: value });
    }
  };

  const getImageUrl = (image) => {
    if (!image) return "";
    if (image instanceof File) return URL.createObjectURL(image);
    if (typeof image === "string") {
      if (image.startsWith("http")) return image;
      if (image.startsWith("/uploads")) return `${API_BASE_URL}${image}`;
      return `${API_BASE_URL}/${image.replace(/^\//, "")}`;
    }
    return "";
  };

  const handleAdd = async () => {
    try {
      setError("");
      setSuccessOpen(false);
      setLoading(true);
      
      if (!newHoliday.title || !newHoliday.date_start || !newHoliday.date_end || !newHoliday.status) {
        setError("Please fill in Title, Date Range (Start & End), and Status");
        setLoading(false);
        return;
      }
      if (newHoliday.holiday_type === "partial_day" && !newHoliday.effective_time) {
        setError("Please set the time a partial-day holiday starts");
        setLoading(false);
        return;
      }

      const formData = new FormData();
      formData.append("title", newHoliday.title);
      formData.append("about", newHoliday.about || "");
      formData.append("date_start", newHoliday.date_start);
      formData.append("date_end", newHoliday.date_end);
      formData.append("status", newHoliday.status);
      formData.append(
        "branch",
        newHoliday.branch === "all" || newHoliday.branch === "" || newHoliday.branch == null
          ? "all"
          : String(newHoliday.branch),
      );
      formData.append("cws_scope", serializeCwsScope(newHoliday.cws_scope));
      formData.append("holiday_type", newHoliday.holiday_type || "whole_day");
      formData.append(
        "effective_time",
        newHoliday.holiday_type === "partial_day" ? newHoliday.effective_time || "" : "",
      );
      if (newHoliday.image) formData.append("image", newHoliday.image);

      await axios.post(`${API_BASE_URL}/holiday`, formData, {
        headers: { Authorization: getAuthHeaders().headers.Authorization },
      });
      fetchHoliday();
      setNewHoliday({ title: "", about: "", date_start: "", date_end: "", status: "Active", branch: "all", image: null, cws_scope: [...CWS_DEFAULT_HOLIDAY_SCOPE], holiday_type: "whole_day", effective_time: "" });
      setSuccessAction("create");
      setSuccessOpen(true);
      setLoading(false);
    } catch (error) {
      console.error("Error adding holiday data", error);
      setError("Failed to add holiday");
      setLoading(false);
    }
  };

  const handleEdit = (item) => {
    setEditingId(item.id);
    setEditForm({
      title: item.title || item.description || "",
      about: item.about || "",
      date_start: item.date_start ? new Date(item.date_start).toISOString().split("T")[0] : "",
      date_end: item.date_end ? new Date(item.date_end).toISOString().split("T")[0] : "",
      status: item.status || "Active",
      branch:
        item.branch === null || item.branch === undefined || item.branch === ""
          ? "all"
          : String(normalizeBranchCode(item.branch) ?? "all"),
      image: item.image || null,
      cws_scope: parseCwsScope(item.cws_scope),
      holiday_type: item.holiday_type === "partial_day" ? "partial_day" : "whole_day",
      effective_time: item.effective_time ? String(item.effective_time).slice(0, 5) : "",
    });
    setIsEditingHoliday(false);
    setOpenEditModal(true);
    setError("");
  };

  const handleCloseEditModal = () => {
    setOpenEditModal(false);
    setIsEditingHoliday(false);
    setEditingId(null);
  };

  const handleSaveEdit = async () => {
    try {
      setError("");
      setSuccessOpen(false);
      if (editForm.holiday_type === "partial_day" && !editForm.effective_time) {
        setError("Please set the time a partial-day holiday starts");
        return;
      }
      setLoading(true);

      const payload = new FormData();
      payload.append("title", editForm.title || "");
      payload.append("about", editForm.about || "");
      payload.append("date_start", editForm.date_start || "");
      payload.append("date_end", editForm.date_end || "");
      payload.append("status", editForm.status || "Active");
      payload.append(
        "branch",
        editForm.branch === "all" || editForm.branch === "" || editForm.branch == null
          ? "all"
          : String(editForm.branch),
      );
      payload.append("cws_scope", serializeCwsScope(editForm.cws_scope));
      payload.append("holiday_type", editForm.holiday_type || "whole_day");
      payload.append(
        "effective_time",
        editForm.holiday_type === "partial_day" ? editForm.effective_time || "" : "",
      );
      if (editForm.image && editForm.image instanceof File) {
        payload.append("image", editForm.image);
      }

      await axios.put(`${API_BASE_URL}/holiday/${editingId}`, payload, {
        headers: { Authorization: getAuthHeaders().headers.Authorization },
      });
      setOpenEditModal(false);
      setIsEditingHoliday(false);
      setEditingId(null);
      fetchHoliday();
      setSuccessAction("edit");
      setSuccessOpen(true);
      setLoading(false);
    } catch (error) {
      console.error("Error updating holiday record", error);
      setError("Failed to update record");
      setLoading(false);
    }
  };

  const handleDelete = (id, titleOrDescription) => {
    setDeleteItemId(id);
    setDeleteItemTitle(titleOrDescription);
    setDeleteDialogOpen(true);
  };

  const confirmDelete = async () => {
    try {
      setLoading(true);
      await axios.delete(`${API_BASE_URL}/holiday/${deleteItemId}`, getAuthHeaders());
      fetchHoliday();
      setSuccessAction("delete");
      setSuccessOpen(true);
      setLoading(false);
      setDeleteDialogOpen(false);
      setDeleteItemId(null);
      setDeleteItemTitle("");
    } catch (error) {
      console.error("Error deleting holiday record", error);
      setError("Failed to delete record");
      setLoading(false);
      setDeleteDialogOpen(false);
    }
  };

  const cancelDelete = () => {
    setDeleteDialogOpen(false);
    setDeleteItemId(null);
    setDeleteItemTitle("");
  };

  const formatDateForDisplay = (dateString) => {
    if (!dateString) return "";
    try {
      const date = new Date(dateString);
      return date.toLocaleDateString("en-US", {
        year: "numeric",
        month: "short",
        day: "numeric",
      });
    } catch (error) {
      return dateString;
    }
  };

  const formatDateRange = (start, end) => {
    if (!start && !end) return "—";
    const s = formatDateForDisplay(start);
    const e = formatDateForDisplay(end);
    if (s === e) return s;
    return `${s} – ${e}`;
  };

  const getStatusColor = (status) => {
    switch (status?.toLowerCase()) {
      case 'active':
        return {
          sx: { bgcolor: alpha('#2e7d32', 0.15), color: '#2e7d32' },
          icon: <CheckCircle />,
        };
      case 'inactive':
        return {
          sx: { bgcolor: alpha('#757575', 0.2), color: '#616161' },
          icon: <Cancel />,
        };
      default:
        return {
          sx: { bgcolor: alpha('#2e7d32', 0.15), color: '#2e7d32' },
          icon: <Info />,
        };
    }
  };

  // ACCESSING 2
  // Loading state
  if (accessLoading) {
    return (
      <Container maxWidth="md" sx={{ py: 8 }}>
        <Box
          sx={{
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
          }}
        >
          <CircularProgress sx={{ color: '#6d2323', mb: 2 }} />
          <Typography variant="h6" sx={{ color: '#6d2323' }}>
            Loading access information...
          </Typography>
        </Box>
      </Container>
    );
  }
  // Access denied state - Now using the reusable component
  if (!accessLoading && hasAccess !== true) {
    return (
      <AccessDenied
        title="Access Denied"
        message="You do not have permission to access Holiday Management. Contact your administrator to request access."
        returnPath="/admin-home"
        returnButtonText="Return to Home"
      />
    );
  }
  //ACCESSING END2

  return (
    <Box sx={{ py: { xs: 2, md: 4 }, mt: { xs: 0, md: -5 }, width: '100%', maxWidth: '1600px', mx: 'auto', overflowX: 'hidden' }}>
      <Box sx={{ px: { xs: 2, sm: 3, md: 6 } }}>
        {/* Header - aligned with College.jsx */}
        <Fade in timeout={500}>
          <Box sx={{ mb: 4 }}>
            <GlassCard>
              <Box
                sx={{
                  p: 5,
                  background: `linear-gradient(135deg, ${primaryColor} 0%, ${secondaryColor} 100%)`,
                  color: accentColor,
                  position: 'relative',
                  overflow: 'hidden',
                }}
              >
                <Box sx={{ position: 'absolute', top: -50, right: -50, width: 200, height: 200, background: 'radial-gradient(circle, rgba(109,35,35,0.1) 0%, rgba(109,35,35,0) 70%)' }} />
                <Box sx={{ position: 'absolute', bottom: -30, left: '30%', width: 150, height: 150, background: 'radial-gradient(circle, rgba(109,35,35,0.08) 0%, rgba(109,35,35,0) 70%)' }} />
                <Box display="flex" alignItems="center" justifyContent="space-between" position="relative" zIndex={1}>
                  <Box display="flex" alignItems="center">
                    <Avatar sx={{ bgcolor: 'rgba(109,35,35,0.15)', mr: 4, width: 64, height: 64, boxShadow: '0 8px 24px rgba(109,35,35,0.15)' }}>
                      <EventIcon sx={{ color: accentColor, fontSize: 32 }} />
                    </Avatar>
                    <Box>
                      <Typography variant="h4" component="h1" sx={{ fontWeight: 700, mb: 1, lineHeight: 1.2, color: accentColor }}>
                        Holiday Management
                      </Typography>
                      <Typography variant="body1" sx={{ opacity: 0.8, fontWeight: 400, color: accentDark }}>
                        Manage and track official holidays each year
                      </Typography>
                    </Box>
                  </Box>
                  <Box display="flex" alignItems="center" gap={2}>
                    <Chip label={`${data.length} Holidays`} size="small" sx={{ bgcolor: 'rgba(109,35,35,0.15)', color: accentColor, fontWeight: 500, '& .MuiChip-label': { px: 1 } }} />
                    <Tooltip title="Refresh Holidays">
                      <IconButton onClick={fetchHoliday} disabled={loading} sx={{ bgcolor: 'rgba(109,35,35,0.1)', '&:hover': { bgcolor: 'rgba(109,35,35,0.2)' }, color: accentColor, width: 48, height: 48, '&:disabled': { bgcolor: 'rgba(109,35,35,0.05)', color: 'rgba(109,35,35,0.3)' } }}>
                        {loading ? <CircularProgress size={24} sx={{ color: accentColor }} /> : <Refresh />}
                      </IconButton>
                    </Tooltip>
                  </Box>
                </Box>
              </Box>
            </GlassCard>
          </Box>
        </Fade>

        {/* Success Overlay */}
        <SuccessfulOverlay open={successOpen} action={successAction} onClose={() => setSuccessOpen(false)} />

        {/* Error Alert */}
        {error && (
          <Backdrop open={true} sx={{ zIndex: 9999, backdropFilter: 'blur(8px)', backgroundColor: 'rgba(0, 0, 0, 0.5)' }} onClick={() => setError('')}>
            <Fade in timeout={300}>
              <Box onClick={(e) => e.stopPropagation()} sx={{ position: 'relative', minWidth: '400px', maxWidth: '600px' }}>
                <Alert severity="error" sx={{ borderRadius: 4, boxShadow: '0 12px 48px rgba(0, 0, 0, 0.4)', fontSize: '1.1rem', p: 3, '& .MuiAlert-message': { fontWeight: 500 }, '& .MuiAlert-icon': { fontSize: '2rem' } }} icon={<Error />} onClose={() => setError('')}>
                  {error}
                </Alert>
              </Box>
            </Fade>
          </Backdrop>
        )}

        <LoadingOverlay open={loading && !refreshing} message="Processing holiday…" />

        {/* Add New Holiday - GlassCard only, full width */}
        <Fade in timeout={700}>
          <GlassCard sx={{ mb: 4 }}>
            <Box sx={{ p: 4, background: `linear-gradient(135deg, ${primaryColor} 0%, ${secondaryColor} 100%)`, color: accentColor, display: 'flex', alignItems: 'center', boxShadow: '0 2px 4px rgba(0, 0, 0, 0.1)' }}>
              <EventIcon sx={{ fontSize: '1.8rem', mr: 2 }} />
              <Box>
                <Typography variant="h6" sx={{ fontWeight: 'bold' }}>Add New Holiday</Typography>
                <Typography variant="caption" sx={{ opacity: 0.9 }}>Fill in the holiday information</Typography>
              </Box>
            </Box>
            <Box sx={{ p: 4 }}>
              <Grid container spacing={3}>
                <Grid item xs={12} md={6}>
                  <ModernTextField
                    fullWidth
                    label="Title"
                    name="title"
                    value={newHoliday.title}
                    onChange={handleNewChange}
                    required
                  />
                </Grid>
                <Grid item xs={12} md={6}>
                  <RichTextEditor
                    value={newHoliday.about}
                    onChange={(html) => setNewHoliday((p) => ({ ...p, about: html }))}
                    placeholder="About"
                    minHeight={48}
                  />
                </Grid>
                <Grid item xs={12} md={3}>
                  <ModernTextField
                    fullWidth
                    label="Date Range Start"
                    name="date_start"
                    type="date"
                    value={newHoliday.date_start}
                    onChange={handleNewChange}
                    InputLabelProps={{ shrink: true }}
                    required
                  />
                </Grid>
                <Grid item xs={12} md={3}>
                  <ModernTextField
                    fullWidth
                    label="Date Range End"
                    name="date_end"
                    type="date"
                    value={newHoliday.date_end}
                    onChange={handleNewChange}
                    InputLabelProps={{ shrink: true }}
                    required
                  />
                </Grid>
                <Grid item xs={12} md={3}>
                  <FormControl fullWidth>
                    <InputLabel
                      sx={{
                        fontWeight: 500,
                        color: settings?.textPrimaryColor || '#6D2323',
                        "&.Mui-focused": { color: settings?.primaryColor || '#894444' },
                      }}
                    >
                      Status
                    </InputLabel>
                    <Select
                      name="status"
                      value={newHoliday.status}
                      onChange={handleNewChange}
                      label="Status"
                      sx={{
                        borderRadius: 3,
                        backgroundColor: "rgba(255, 255, 255, 0.8)",
                        "&:hover": {
                          backgroundColor: "rgba(255, 255, 255, 0.95)",
                        },
                        "&.Mui-focused": {
                          boxShadow: `0 4px 20px ${settings?.primaryColor || '#894444'}40`,
                          backgroundColor: "rgba(255, 255, 255, 1)",
                        },
                        "& .MuiOutlinedInput-notchedOutline": {
                          borderColor: alpha(settings?.primaryColor || '#894444', 0.3),
                        },
                        "&:hover .MuiOutlinedInput-notchedOutline": {
                          borderColor: alpha(settings?.primaryColor || '#894444', 0.5),
                        },
                        "&.Mui-focused .MuiOutlinedInput-notchedOutline": {
                          borderColor: settings?.primaryColor || '#894444',
                        },
                      }}
                    >
                      {statusOptions.map((option) => (
                        <MenuItem key={option} value={option}>
                          {option}
                        </MenuItem>
                      ))}
                    </Select>
                  </FormControl>
                </Grid>
                <Grid item xs={12} md={3}>
                  <FormControl fullWidth>
                    <InputLabel
                      sx={{
                        fontWeight: 500,
                        color: settings?.textPrimaryColor || '#6D2323',
                        "&.Mui-focused": { color: settings?.primaryColor || '#894444' },
                      }}
                    >
                      Branch
                    </InputLabel>
                    <Select
                      name="branch"
                      value={newHoliday.branch ?? "all"}
                      onChange={handleNewChange}
                      label="Branch"
                      sx={{
                        borderRadius: 3,
                        backgroundColor: "rgba(255, 255, 255, 0.8)",
                      }}
                    >
                      {BRANCHES.map((b) => (
                        <MenuItem
                          key={b.code === null ? "all" : String(b.code)}
                          value={b.code === null ? "all" : String(b.code)}
                        >
                          {b.label}
                        </MenuItem>
                      ))}
                    </Select>
                  </FormControl>
                </Grid>
                <Grid item xs={12} md={3}>
                  <FormControl fullWidth>
                    <InputLabel sx={{ fontWeight: 500, color: settings?.textPrimaryColor || '#6D2323', "&.Mui-focused": { color: settings?.primaryColor || '#894444' } }}>
                      Holiday Type
                    </InputLabel>
                    <Select
                      value={newHoliday.holiday_type || "whole_day"}
                      onChange={(e) =>
                        setNewHoliday({
                          ...newHoliday,
                          holiday_type: e.target.value,
                          effective_time: e.target.value === "whole_day" ? "" : newHoliday.effective_time,
                        })
                      }
                      label="Holiday Type"
                      sx={{ borderRadius: 3, backgroundColor: "rgba(255, 255, 255, 0.8)" }}
                    >
                      <MenuItem value="whole_day">Whole Day</MenuItem>
                      <MenuItem value="partial_day">Partial Day</MenuItem>
                    </Select>
                  </FormControl>
                </Grid>
                {newHoliday.holiday_type === "partial_day" && (
                  <Grid item xs={12} md={3}>
                    <ModernTextField
                      fullWidth
                      label="Holiday Starts At"
                      type="time"
                      value={newHoliday.effective_time || ""}
                      onChange={(e) => setNewHoliday({ ...newHoliday, effective_time: e.target.value })}
                      InputLabelProps={{ shrink: true }}
                      helperText="Work before this time still counts"
                      required
                    />
                  </Grid>
                )}
                <Grid item xs={12}>
                  <Typography variant="subtitle2" sx={{ mb: 0.5, color: settings?.textPrimaryColor || '#6D2323', fontWeight: 600 }}>
                    Compressed week (8 hours)
                    <Box component="span" sx={{ fontWeight: 400, opacity: 0.7, ml: 0.5 }}>(optional)</Box>
                  </Typography>
                  <CwsScopeCheckboxes
                    value={newHoliday.cws_scope}
                    onChange={(next) => setNewHoliday({ ...newHoliday, cws_scope: next })}
                    dateStart={newHoliday.date_start}
                    dateEnd={newHoliday.date_end}
                    accent={accentColor}
                  />
                </Grid>
                <Grid item xs={12}>
                  <Typography variant="subtitle2" sx={{ mb: 1, color: settings?.textPrimaryColor || '#6D2323', fontWeight: 600 }}>
                    Picture (optional) — shown in announcements & carousel
                  </Typography>
                  <Box sx={{ display: "flex", alignItems: "center", gap: 2 }}>
                    <ProfessionalButton
                      variant="outlined"
                      component="label"
                      startIcon={<ImageIcon />}
                      sx={{
                        borderColor: settings?.primaryColor || '#894444',
                        color: settings?.primaryColor || '#894444',
                        "&:hover": {
                          borderColor: settings?.secondaryColor || '#6d2323',
                          bgcolor: alpha(settings?.primaryColor || '#894444', 0.05),
                        },
                      }}
                    >
                      Upload Picture
                      <input type="file" hidden name="image" accept="image/*" onChange={handleNewChange} />
                    </ProfessionalButton>
                    {newHoliday.image && (
                      <Box sx={{ display: "flex", alignItems: "center", gap: 2 }}>
                        <Typography variant="body2" sx={{ color: settings?.textPrimaryColor || '#6D2323' }}>
                          {newHoliday.image.name}
                        </Typography>
                        <img
                          src={getImageUrl(newHoliday.image)}
                          alt="Preview"
                          style={{ maxWidth: 120, maxHeight: 70, borderRadius: 8 }}
                        />
                      </Box>
                    )}
                  </Box>
                </Grid>
                <Grid item xs={12}>
                  <ProfessionalButton
                    onClick={handleAdd}
                    variant="contained"
                    startIcon={<AddIcon />}
                    disabled={loading}
                    fullWidth
                    sx={{
                      bgcolor: accentColor,
                      color: primaryColor,
                      "&:hover": { bgcolor: accentDark },
                    }}
                  >
                    {loading ? 'Adding...' : 'Add Holiday'}
                  </ProfessionalButton>
                </Grid>
              </Grid>
            </Box>
          </GlassCard>
        </Fade>

        {/* Holiday Records - GlassCard only, full width */}
        <Fade in timeout={900}>
          <GlassCard>
            <Box sx={{ p: 4, background: `linear-gradient(135deg, ${primaryColor} 0%, ${secondaryColor} 100%)`, color: accentColor, display: 'flex', alignItems: 'center', justifyContent: 'space-between', boxShadow: '0 2px 4px rgba(0, 0, 0, 0.1)' }}>
              <Box sx={{ display: 'flex', alignItems: 'center' }}>
                <EventIcon sx={{ fontSize: '1.8rem', mr: 2 }} />
                <Box>
                  <Typography variant="h6" sx={{ fontWeight: 'bold' }}>Holiday Records</Typography>
                  <Typography variant="caption" sx={{ opacity: 0.9 }}>View and manage existing records</Typography>
                </Box>
              </Box>
              <ModernTextField
                size="small"
                variant="outlined"
                placeholder="Search by title, about, or status"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                sx={{ width: 300 }}
                InputProps={{
                  startAdornment: (
                    <InputAdornment position="start">
                      <SearchIcon sx={{ color: accentColor, mr: 1 }} />
                    </InputAdornment>
                  ),
                }}
              />
            </Box>
            <Box sx={{ width: "100%" }}>
                <PremiumTableContainer elevation={0}>
                  <Table sx={{ minWidth: 800, width: "100%" }}>
                    <TableHead sx={{ bgcolor: alpha(settings?.accentColor || '#FEF9E1', 0.7) }}>
                      <TableRow>
                        <PremiumTableCell isHeader sx={{ color: settings?.textPrimaryColor || '#6D2323', width: "10%" }}>
                          No.
                        </PremiumTableCell>
                        <PremiumTableCell isHeader sx={{ color: settings?.textPrimaryColor || '#6D2323', width: "20%" }}>
                          Title
                        </PremiumTableCell>
                        <PremiumTableCell isHeader sx={{ color: settings?.textPrimaryColor || '#6D2323', width: "18%" }}>
                          About
                        </PremiumTableCell>
                        <PremiumTableCell isHeader sx={{ color: settings?.textPrimaryColor || '#6D2323', width: "10%" }}>
                          Image
                        </PremiumTableCell>
                        <PremiumTableCell isHeader sx={{ color: settings?.textPrimaryColor || '#6D2323', width: "18%" }}>
                          Date Range
                        </PremiumTableCell>
                        <PremiumTableCell isHeader sx={{ color: settings?.textPrimaryColor || '#6D2323', width: "12%" }}>
                          Status
                        </PremiumTableCell>
                        <PremiumTableCell isHeader sx={{ color: settings?.textPrimaryColor || '#6D2323', width: "10%" }}>
                          Branch
                        </PremiumTableCell>
                        <PremiumTableCell isHeader sx={{ color: settings?.textPrimaryColor || '#6D2323', width: "16%", textAlign: "center" }}>
                          Actions
                        </PremiumTableCell>
                      </TableRow>
                    </TableHead>
                    <TableBody>
                      {filteredData.length === 0 ? (
                        <TableRow>
                          <TableCell
                            colSpan={8}
                            sx={{ textAlign: "center", py: 8 }}
                          >
                            <Box sx={{ textAlign: "center" }}>
                              <Info
                                sx={{
                                  fontSize: 80,
                                  color: alpha(settings?.primaryColor || '#894444', 0.3),
                                  mb: 3,
                                }}
                              />
                              <Typography
                                variant="h5"
                                color={alpha(settings?.primaryColor || '#894444', 0.6)}
                                gutterBottom
                                sx={{ fontWeight: 600 }}
                              >
                                No Holidays Found
                              </Typography>
                              <Typography
                                variant="body1"
                                color={alpha(settings?.primaryColor || '#894444', 0.4)}
                              >
                                {searchQuery
                                  ? "Try adjusting your search criteria"
                                  : "No holidays available"}
                              </Typography>
                            </Box>
                          </TableCell>
                        </TableRow>
                      ) : (
                        filteredData.map((item, index) => (
                          <TableRow
                            key={item.id}
                            sx={{
                              "&:nth-of-type(even)": {
                                bgcolor: alpha(settings?.accentColor || '#FEF9E1', 0.3),
                              },
                              "&:hover": { bgcolor: alpha(settings?.primaryColor || '#894444', 0.05) },
                              transition: "all 0.2s ease",
                            }}
                          >
                            <PremiumTableCell sx={{ fontWeight: 600, color: settings?.textPrimaryColor || '#6D2323', width: "10%" }}>
                              {index + 1}
                            </PremiumTableCell>
                            <PremiumTableCell sx={{ color: settings?.textPrimaryColor || '#6D2323', width: "20%" }}>
                              {item.title || item.description}
                              {parseCwsScope(item.cws_scope).length > 0 && (
                                <Tooltip title={`Compressed week (8 hrs): ${cwsScopeLabel(item.cws_scope)}`}>
                                  <Chip
                                    label="8-hr week"
                                    size="small"
                                    sx={{ ml: 1, height: 20, fontSize: '0.68rem', fontWeight: 700, bgcolor: alpha('#ed6c02', 0.12), color: '#b45309' }}
                                  />
                                </Tooltip>
                              )}
                            </PremiumTableCell>
                            <PremiumTableCell sx={{ color: settings?.textPrimaryColor || '#6D2323', width: "18%" }}>
                              {(() => { const t = richTextToPlain(item.about); return t.length > 50 ? `${t.slice(0, 50)}…` : t; })()}
                            </PremiumTableCell>
                            <PremiumTableCell sx={{ width: "10%" }}>
                              {item.image ? (
                                <img
                                  src={getImageUrl(item.image)}
                                  alt={item.title || item.description}
                                  style={{ width: 56, height: 40, objectFit: "cover", borderRadius: 8 }}
                                />
                              ) : (
                                <Typography variant="body2" sx={{ color: alpha(settings?.textPrimaryColor || '#6D2323', 0.5) }}>—</Typography>
                              )}
                            </PremiumTableCell>
                            <PremiumTableCell sx={{ color: settings?.textPrimaryColor || '#6D2323', width: "18%" }}>
                              {formatDateRange(item.date_start, item.date_end) || formatDateForDisplay(item.date)}
                              {item.holiday_type === "partial_day" && item.effective_time && (
                                <Chip
                                  label={`From ${formatSuspensionEffectiveTime(item.effective_time)}`}
                                  size="small"
                                  sx={{ ml: 1, height: 20, fontSize: '0.68rem', fontWeight: 700, bgcolor: alpha('#ed6c02', 0.12), color: '#b45309' }}
                                />
                              )}
                            </PremiumTableCell>
                            <PremiumTableCell sx={{ width: "12%" }}>
                              <Chip
                                label={item.status}
                                size="small"
                                icon={getStatusColor(item.status).icon}
                                sx={{
                                  ...getStatusColor(item.status).sx,
                                  fontWeight: 600,
                                  padding: "4px 8px",
                                }}
                              />
                            </PremiumTableCell>
                            <PremiumTableCell sx={{ color: settings?.textPrimaryColor || '#6D2323', width: "10%" }}>
                              {branchLabel(item.branch)}
                            </PremiumTableCell>
                            <PremiumTableCell sx={{ textAlign: "center", width: "16%" }}>
                              <Box sx={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 2 }}>
                                <Tooltip title="Edit Holiday">
                                  <ProfessionalButton
                                    onClick={() => handleEdit(item)}
                                    variant="contained"
                                    startIcon={<EditIcon />}
                                    sx={{
                                      bgcolor: settings?.updateButtonColor || settings?.primaryColor || '#894444',
                                      color: settings?.accentColor || '#FEF9E1',
                                      minWidth: '120px',
                                      "&:hover": { bgcolor: settings?.updateButtonHoverColor || settings?.secondaryColor || '#6d2323' },
                                    }}
                                  >
                                    Edit
                                  </ProfessionalButton>
                                </Tooltip>
                                <Tooltip title="Delete Holiday">
                                  <ProfessionalButton
                                    onClick={() => handleDelete(item.id, item.title || item.description)}
                                    variant="outlined"
                                    startIcon={<DeleteIcon />}
                                    sx={{
                                      borderColor: settings?.deleteButtonColor || settings?.primaryColor || '#6d2323',
                                      color: settings?.deleteButtonColor || settings?.primaryColor || '#6d2323',
                                      minWidth: '120px',
                                      '&:hover': {
                                        backgroundColor: alpha(settings?.deleteButtonColor || settings?.primaryColor || '#6d2323', 0.1),
                                        borderColor: settings?.deleteButtonHoverColor || settings?.secondaryColor || '#a31d1d',
                                        color: settings?.deleteButtonHoverColor || settings?.secondaryColor || '#a31d1d',
                                      },
                                    }}
                                  >
                                    Delete
                                  </ProfessionalButton>
                                </Tooltip>
                              </Box>
                            </PremiumTableCell>
                          </TableRow>
                        ))
                      )}
                    </TableBody>
                  </Table>
                </PremiumTableContainer>
            </Box>
          </GlassCard>
        </Fade>

        {/* Edit Modal - same pattern as Children: view mode (Edit + Delete) then edit mode (Cancel + Save) */}
        <Dialog
          open={openEditModal}
          onClose={handleCloseEditModal}
          maxWidth="md"
          fullWidth
          PaperProps={{
            sx: {
              borderRadius: 4,
              bgcolor: settings?.accentColor || '#FEF9E1',
            },
          }}
        >
          <DialogTitle
            sx={{
              background: `linear-gradient(135deg, ${settings?.primaryColor || '#894444'} 0%, ${settings?.secondaryColor || '#6d2323'} 100%)`,
              color: settings?.accentColor || '#FEF9E1',
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              p: 3,
              fontWeight: 700,
            }}
          >
            <Box sx={{ display: "flex", alignItems: "center", gap: 2 }}>
              <EditIcon sx={{ fontSize: 30 }} />
              {isEditingHoliday ? "Edit Holiday" : "Holiday Details"}
            </Box>
            <IconButton onClick={handleCloseEditModal} sx={{ color: settings?.accentColor || '#FEF9E1' }}>
              <CloseIcon />
            </IconButton>
          </DialogTitle>
          <DialogContent sx={{ p: 4 }}>
            {error && (
              <Alert severity="error" sx={{ mt: 2, mb: 2 }}>
                {error}
              </Alert>
            )}
            {!isEditingHoliday ? (
              <Grid container spacing={2}>
                <Grid item xs={12}>
                  <Typography variant="subtitle2" sx={{ color: settings?.textPrimaryColor || '#6D2323', fontWeight: 600 }}>Title</Typography>
                  <Typography variant="body1" sx={{ mt: 0.5 }}>{editForm.title || "—"}</Typography>
                </Grid>
                <Grid item xs={12}>
                  <Typography variant="subtitle2" sx={{ color: settings?.textPrimaryColor || '#6D2323', fontWeight: 600 }}>About</Typography>
                  <RichTextView value={editForm.about} fallback="—" sx={{ mt: 0.5, fontSize: "1rem" }} />
                </Grid>
                <Grid item xs={12} md={6}>
                  <Typography variant="subtitle2" sx={{ color: settings?.textPrimaryColor || '#6D2323', fontWeight: 600 }}>Date Start</Typography>
                  <Typography variant="body1" sx={{ mt: 0.5 }}>{editForm.date_start ? formatDateForDisplay(editForm.date_start) : "—"}</Typography>
                </Grid>
                <Grid item xs={12} md={6}>
                  <Typography variant="subtitle2" sx={{ color: settings?.textPrimaryColor || '#6D2323', fontWeight: 600 }}>Date End</Typography>
                  <Typography variant="body1" sx={{ mt: 0.5 }}>{editForm.date_end ? formatDateForDisplay(editForm.date_end) : "—"}</Typography>
                </Grid>
                <Grid item xs={12}>
                  <Typography variant="subtitle2" sx={{ color: settings?.textPrimaryColor || '#6D2323', fontWeight: 600 }}>Status</Typography>
                  <Typography variant="body1" sx={{ mt: 0.5 }}>{editForm.status || "—"}</Typography>
                </Grid>
                <Grid item xs={12}>
                  <Typography variant="subtitle2" sx={{ color: settings?.textPrimaryColor || '#6D2323', fontWeight: 600 }}>Branch</Typography>
                  <Typography variant="body1" sx={{ mt: 0.5 }}>{branchLabel(editForm.branch === "all" ? null : editForm.branch)}</Typography>
                </Grid>
                <Grid item xs={12}>
                  <Typography variant="subtitle2" sx={{ color: settings?.textPrimaryColor || '#6D2323', fontWeight: 600 }}>Holiday Type</Typography>
                  <Typography variant="body1" sx={{ mt: 0.5, mb: 2 }}>
                    {editForm.holiday_type === "partial_day"
                      ? `Partial day — from ${formatSuspensionEffectiveTime(editForm.effective_time)}`
                      : "Whole day"}
                  </Typography>
                  <Typography variant="subtitle2" sx={{ color: settings?.textPrimaryColor || '#6D2323', fontWeight: 600 }}>Compressed Week (8 hours)</Typography>
                  <Typography variant="body1" sx={{ mt: 0.5 }}>{cwsScopeLabel(editForm.cws_scope) || "Off"}</Typography>
                </Grid>
                {editForm.image && (
                  <Grid item xs={12}>
                    <Typography variant="subtitle2" sx={{ color: settings?.textPrimaryColor || '#6D2323', fontWeight: 600 }}>Image</Typography>
                    <Box sx={{ mt: 1 }}>
                      <img src={getImageUrl(editForm.image)} alt="Holiday" style={{ maxWidth: 200, maxHeight: 120, borderRadius: 8, objectFit: 'cover' }} />
                    </Box>
                  </Grid>
                )}
              </Grid>
            ) : (
            <Grid container spacing={3}>
              <Grid item xs={12}>
                <ModernTextField
                  fullWidth
                  label="Title"
                  name="title"
                  value={editForm.title || ""}
                  onChange={(e) => setEditForm({ ...editForm, title: e.target.value })}
                  sx={{ marginTop: 5}}
                />
              </Grid>
              <Grid item xs={12}>
                <RichTextEditor
                  value={editForm.about || ""}
                  onChange={(html) => setEditForm((p) => ({ ...p, about: html }))}
                  placeholder="About"
                  minHeight={56}
                />
              </Grid>
              <Grid item xs={12} md={6}>
                <ModernTextField
                  fullWidth
                  label="Date Range Start"
                  name="date_start"
                  type="date"
                  value={editForm.date_start || ""}
                  onChange={(e) => setEditForm({ ...editForm, date_start: e.target.value })}
                  InputLabelProps={{ shrink: true }}
                />
              </Grid>
              <Grid item xs={12} md={6}>
                <ModernTextField
                  fullWidth
                  label="Date Range End"
                  name="date_end"
                  type="date"
                  value={editForm.date_end || ""}
                  onChange={(e) => setEditForm({ ...editForm, date_end: e.target.value })}
                  InputLabelProps={{ shrink: true }}
                />
              </Grid>
              <Grid item xs={12} md={6}>
                <FormControl fullWidth>
                  <InputLabel
                    sx={{
                      fontWeight: 500,
                      color: settings?.textPrimaryColor || '#6D2323',
                      "&.Mui-focused": { color: settings?.primaryColor || '#894444' },
                    }}
                  >
                    Status
                  </InputLabel>
                  <Select
                    name="status"
                    value={editForm.status || ""}
                    onChange={(e) => setEditForm({ ...editForm, status: e.target.value })}
                    label="Status"
                    sx={{
                      borderRadius: 3,
                      backgroundColor: "rgba(255, 255, 255, 0.8)",
                      "&:hover": {
                        backgroundColor: "rgba(255, 255, 255, 0.95)",
                      },
                      "&.Mui-focused": {
                        boxShadow: `0 4px 20px ${settings?.primaryColor || '#894444'}40`,
                        backgroundColor: "rgba(255, 255, 255, 1)",
                      },
                      "& .MuiOutlinedInput-notchedOutline": {
                        borderColor: alpha(settings?.primaryColor || '#894444', 0.3),
                      },
                      "&:hover .MuiOutlinedInput-notchedOutline": {
                        borderColor: alpha(settings?.primaryColor || '#894444', 0.5),
                      },
                      "&.Mui-focused .MuiOutlinedInput-notchedOutline": {
                        borderColor: settings?.primaryColor || '#894444',
                      },
                    }}
                  >
                    {statusOptions.map((option) => (
                      <MenuItem key={option} value={option}>
                        {option}
                      </MenuItem>
                    ))}
                  </Select>
                </FormControl>
              </Grid>
              <Grid item xs={12} md={6}>
                <FormControl fullWidth>
                  <InputLabel
                    sx={{
                      fontWeight: 500,
                      color: settings?.textPrimaryColor || '#6D2323',
                      "&.Mui-focused": { color: settings?.primaryColor || '#894444' },
                    }}
                  >
                    Branch
                  </InputLabel>
                  <Select
                    name="branch"
                    value={editForm.branch ?? "all"}
                    onChange={(e) => setEditForm({ ...editForm, branch: e.target.value })}
                    label="Branch"
                    sx={{
                      borderRadius: 3,
                      backgroundColor: "rgba(255, 255, 255, 0.8)",
                    }}
                  >
                    {BRANCHES.map((b) => (
                      <MenuItem
                        key={b.code === null ? "all" : String(b.code)}
                        value={b.code === null ? "all" : String(b.code)}
                      >
                        {b.label}
                      </MenuItem>
                    ))}
                  </Select>
                </FormControl>
              </Grid>
              <Grid item xs={12} md={6}>
                <FormControl fullWidth>
                  <InputLabel sx={{ fontWeight: 500, color: settings?.textPrimaryColor || '#6D2323', "&.Mui-focused": { color: settings?.primaryColor || '#894444' } }}>
                    Holiday Type
                  </InputLabel>
                  <Select
                    value={editForm.holiday_type || "whole_day"}
                    onChange={(e) =>
                      setEditForm({
                        ...editForm,
                        holiday_type: e.target.value,
                        effective_time: e.target.value === "whole_day" ? "" : editForm.effective_time,
                      })
                    }
                    label="Holiday Type"
                    sx={{ borderRadius: 3, backgroundColor: "rgba(255, 255, 255, 0.8)" }}
                  >
                    <MenuItem value="whole_day">Whole Day</MenuItem>
                    <MenuItem value="partial_day">Partial Day</MenuItem>
                  </Select>
                </FormControl>
              </Grid>
              {editForm.holiday_type === "partial_day" && (
                <Grid item xs={12} md={6}>
                  <ModernTextField
                    fullWidth
                    label="Holiday Starts At"
                    type="time"
                    value={editForm.effective_time || ""}
                    onChange={(e) => setEditForm({ ...editForm, effective_time: e.target.value })}
                    InputLabelProps={{ shrink: true }}
                    helperText="Work before this time still counts"
                    required
                  />
                </Grid>
              )}
              <Grid item xs={12}>
                <Typography variant="subtitle2" sx={{ mb: 0.5, color: settings?.textPrimaryColor || '#6D2323', fontWeight: 600 }}>
                  Compressed week (8 hours)
                  <Box component="span" sx={{ fontWeight: 400, opacity: 0.7, ml: 0.5 }}>(optional)</Box>
                </Typography>
                <CwsScopeCheckboxes
                  value={editForm.cws_scope}
                  onChange={(next) => setEditForm({ ...editForm, cws_scope: next })}
                  dateStart={editForm.date_start}
                  dateEnd={editForm.date_end}
                  accent={accentColor}
                />
              </Grid>
              <Grid item xs={12}>
                {editForm.image && (
                  <Box sx={{ mt: 1, mb: 2 }}>
                    <Typography variant="body2" sx={{ mb: 1, color: settings?.textPrimaryColor || '#6D2323' }}>
                      Current picture:
                    </Typography>
                    <img
                      src={getImageUrl(editForm.image)}
                      alt="Current"
                      style={{ maxWidth: 160, maxHeight: 90, borderRadius: 8 }}
                    />
                  </Box>
                )}
                <Box sx={{ display: "flex", alignItems: "center", gap: 2 }}>
                  <ProfessionalButton
                    variant="outlined"
                    component="label"
                    startIcon={<ImageIcon />}
                    sx={{
                      borderColor: settings?.primaryColor || '#894444',
                      color: settings?.primaryColor || '#894444',
                      "&:hover": {
                        borderColor: settings?.secondaryColor || '#6d2323',
                        bgcolor: alpha(settings?.primaryColor || '#894444', 0.05),
                      },
                    }}
                  >
                    {editForm.image ? "Replace Picture" : "Upload Picture (for announcement/carousel)"}
                    <input
                      type="file"
                      hidden
                      accept="image/*"
                      onChange={(e) =>
                        setEditForm({ ...editForm, image: e.target.files?.[0] ?? editForm.image })
                      }
                    />
                  </ProfessionalButton>
                  {editForm.image && editForm.image instanceof File && (
                    <Typography variant="body2" sx={{ color: settings?.textPrimaryColor || '#6D2323' }}>
                      {editForm.image.name}
                    </Typography>
                  )}
                </Box>
              </Grid>
            </Grid>
            )}
          </DialogContent>
          <DialogActions sx={{ p: 3, bgcolor: alpha(settings?.accentColor || '#FEF9E1', 0.5), display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: 2 }}>
            {!isEditingHoliday ? (
              <>
                <ProfessionalButton
                  onClick={() => setIsEditingHoliday(true)}
                  variant="contained"
                  startIcon={<EditIcon />}
                  sx={{
                    bgcolor: settings?.updateButtonColor || settings?.primaryColor || '#894444',
                    color: settings?.accentColor || '#FEF9E1',
                    minWidth: '120px',
                    '&:hover': { bgcolor: settings?.updateButtonHoverColor || settings?.secondaryColor || '#6d2323' },
                  }}
                >
                  Edit
                </ProfessionalButton>
                <ProfessionalButton
                  onClick={() => {
                    const idToDelete = editingId;
                    const titleToShow = editForm.title || editForm.about;
                    handleCloseEditModal();
                    handleDelete(idToDelete, titleToShow);
                  }}
                  variant="outlined"
                  startIcon={<DeleteIcon />}
                  sx={{
                    borderColor: settings?.deleteButtonColor || settings?.primaryColor || '#6d2323',
                    color: settings?.deleteButtonColor || settings?.primaryColor || '#6d2323',
                    minWidth: '120px',
                    '&:hover': {
                      backgroundColor: alpha(settings?.deleteButtonColor || settings?.primaryColor || '#6d2323', 0.1),
                      borderColor: settings?.deleteButtonHoverColor || settings?.secondaryColor || '#a31d1d',
                      color: settings?.deleteButtonHoverColor || settings?.secondaryColor || '#a31d1d',
                    },
                  }}
                >
                  Delete
                </ProfessionalButton>
              </>
            ) : (
              <>
                <ProfessionalButton
                  onClick={() => setIsEditingHoliday(false)}
                  variant="outlined"
                  startIcon={<CancelIcon />}
                  sx={{
                    borderColor: settings?.cancelButtonColor || '#6c757d',
                    color: settings?.cancelButtonColor || '#6c757d',
                    minWidth: '120px',
                    '&:hover': {
                      borderColor: settings?.cancelButtonHoverColor || '#5a6268',
                      bgcolor: alpha(settings?.cancelButtonColor || '#6c757d', 0.1),
                    },
                  }}
                >
                  Cancel
                </ProfessionalButton>
                <ProfessionalButton
                  onClick={handleSaveEdit}
                  variant="contained"
                  startIcon={<SaveIcon />}
                  disabled={loading}
                  sx={{
                    bgcolor: settings?.updateButtonColor || settings?.primaryColor || '#894444',
                    color: settings?.accentColor || '#FEF9E1',
                    minWidth: '120px',
                    '&:hover': { bgcolor: settings?.updateButtonHoverColor || settings?.secondaryColor || '#6d2323' },
                  }}
                >
                  {loading ? 'Saving...' : 'Save'}
                </ProfessionalButton>
              </>
            )}
          </DialogActions>
        </Dialog>

        {/* Delete Confirmation Dialog */}
        <Dialog
          open={deleteDialogOpen}
          onClose={cancelDelete}
          maxWidth="sm"
          fullWidth
          PaperProps={{
            sx: {
              borderRadius: 4,
              bgcolor: settings?.accentColor || '#FEF9E1',
            },
          }}
        >
          <DialogTitle
            sx={{
              background: `linear-gradient(135deg, ${settings?.primaryColor || '#894444'} 0%, ${settings?.secondaryColor || '#6d2323'} 100%)`,
              color: settings?.accentColor || '#FEF9E1',
              display: "flex",
              alignItems: "center",
              gap: 2,
              p: 3,
              fontWeight: 700,
            }}
          >
            <Warning sx={{ fontSize: 30 }} />
            Confirm Delete
          </DialogTitle>
          <DialogContent sx={{ p: 4 }}>
            <Typography sx={{ color: settings?.textPrimaryColor || '#6D2323', fontSize: "1.1rem", mt: 3 }}>
              Are you sure you want to delete this holiday?
            </Typography>
            {deleteItemTitle && (
              <Box sx={{ 
                mt: 2, 
                p: 2, 
                bgcolor: alpha(settings?.primaryColor || '#894444', 0.1), 
                borderRadius: 2,
                border: `1px solid ${alpha(settings?.primaryColor || '#894444', 0.2)}`
              }}>
                <Typography variant="body2" sx={{ fontWeight: 600, color: settings?.textPrimaryColor || '#6D2323' }}>
                  {deleteItemTitle}
                </Typography>
              </Box>
            )}
            <Typography sx={{ color: settings?.textPrimaryColor || '#6D2323', mt: 2, fontSize: "0.9rem" }}>
              This action cannot be undone.
            </Typography>
          </DialogContent>
          <DialogActions sx={{ p: 3, bgcolor: alpha(settings?.accentColor || '#FEF9E1', 0.5) }}>
            <ProfessionalButton
              onClick={cancelDelete}
              variant="outlined"
              startIcon={<CancelIcon />}
              sx={{
                borderColor: settings?.primaryColor || '#894444',
                color: settings?.primaryColor || '#894444',
                "&:hover": {
                  borderColor: settings?.secondaryColor || '#6d2323',
                  bgcolor: alpha(settings?.primaryColor || '#894444', 0.05),
                },
              }}
            >
              Cancel
            </ProfessionalButton>
            <ProfessionalButton
              onClick={confirmDelete}
              variant="contained"
              startIcon={<DeleteIcon />}
              disabled={loading}
              sx={{
                bgcolor: "#000000",
                color: "#ffffff",
                "&:hover": { bgcolor: "#333333" },
              }}
            >
              {loading ? 'Deleting...' : 'Delete'}
            </ProfessionalButton>
          </DialogActions>
        </Dialog>
      </Box>
    </Box>
  );
};

export default Holiday;