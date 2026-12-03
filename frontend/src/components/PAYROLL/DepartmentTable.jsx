import API_BASE_URL from "../../apiConfig";
import React, { useState, useEffect } from "react";
import axios from "axios";
import {
  Box,
  Grid,
  Modal,
  IconButton,
  CircularProgress,
  Snackbar,
  Alert,
  Typography,
  Fade,
  Tooltip,
  Button,
  TextField,
  ToggleButton,
  ToggleButtonGroup,
  Card,
} from "@mui/material";
import {
  Add as AddIcon,
  Edit as EditIcon,
  Delete as DeleteIcon,
  Save as SaveIcon,
  Cancel as CancelIcon,
  Close,
  Search as SearchIcon,
  ViewList as ViewListIcon,
  ViewModule as ViewModuleIcon,
  Domain as DomainIcon,
  Refresh,
} from "@mui/icons-material";
import { styled, alpha } from "@mui/material/styles";

import LoadingOverlay from "../LoadingOverlay";
import SuccessfulOverlay from "../SuccessfulOverlay";
import AccessDenied from "../AccessDenied";
import { useNavigate } from "react-router-dom";
import usePageAccess from "../../hooks/usePageAccess";
import { useSystemSettings } from "../../hooks/useSystemSettings";
import usePayrollRealtimeRefresh from "../../hooks/usePayrollRealtimeRefresh";

// ── Poppins (loaded once; remove if already in index.html) ────
if (typeof document !== "undefined" && !document.getElementById("poppins-font")) {
  const link = document.createElement("link");
  link.id = "poppins-font";
  link.rel = "stylesheet";
  link.href =
    "https://fonts.googleapis.com/css2?family=Poppins:wght@400;500;600;700&display=swap";
  document.head.appendChild(link);
}

// ── Theme tokens ──────────────────────────────────────────────
const T = {
  accent: "#6d2323",
  accentDark: "#5a1d1d",
  accentDeep: "#3a0f0f",
  accentMid: "#8B4545",
  accentFaint: "rgba(109,35,35,0.06)",
  accentBorder: "rgba(109,35,35,0.16)",
  rowEven: "#ffffff",
  rowOdd: "rgba(109,35,35,0.025)",
  rowHover: "rgba(109,35,35,0.07)",
  text: "#2b1414",
  muted: "#6b6b6b",
  faint: "#a0a0a0",
  surface: "#ffffff",
  page: "#fdf9f8",
  divider: "rgba(0,0,0,0.08)",
  font: '"Poppins", "Segoe UI", system-ui, sans-serif',
};

const scrollbarSx = {
  "&::-webkit-scrollbar": { width: 4 },
  "&::-webkit-scrollbar-thumb": { bgcolor: T.accentBorder, borderRadius: 2 },
  "&::-webkit-scrollbar-track": { bgcolor: "transparent" },
};

// ── Styled components ─────────────────────────────────────────
const SectionCard = styled(Card)({
  borderRadius: 14,
  boxShadow: "0 1px 4px rgba(0,0,0,0.06), 0 6px 24px rgba(58,15,15,0.06)",
  border: `1px solid ${T.accentBorder}`,
  overflow: "hidden",
  background: T.surface,
});

const FieldInput = styled(TextField)({
  "& .MuiOutlinedInput-root": {
    borderRadius: 10,
    fontSize: "0.85rem",
    fontFamily: T.font,
    backgroundColor: "#fff",
    "& fieldset": { borderColor: T.accentBorder },
    "&:hover fieldset": { borderColor: T.accent },
    "&.Mui-focused fieldset": { borderColor: T.accent, borderWidth: 1.5 },
  },
  "& .MuiInputLabel-root.Mui-focused": { color: T.accent },
});

const SearchInput = styled(TextField)({
  "& .MuiInputBase-root": { fontSize: "0.85rem", fontFamily: T.font },
  "& .MuiInput-underline:before": { borderBottom: `1px solid ${T.accentBorder}` },
  "& .MuiInput-underline:hover:not(.Mui-disabled):before": {
    borderBottom: `1px solid ${T.accentMid}`,
  },
  "& .MuiInput-underline:after": { borderBottom: `2px solid ${T.accent}` },
});

const AccentButton = styled(Button)({
  borderRadius: 10,
  textTransform: "none",
  fontFamily: T.font,
  fontWeight: 600,
  fontSize: "0.85rem",
  letterSpacing: "0.01em",
  boxShadow: "none",
  transition: "background-color 0.15s ease, border-color 0.15s ease",
});

// ── Auth helper ───────────────────────────────────────────────
const getAuthHeaders = () => {
  const token = localStorage.getItem("token");
  return {
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
  };
};

// ── Shared code block (the maroon "ID tab") ───────────────────
const CodeBlock = ({ code, width = 68 }) => (
  <Box
    className="dept-code"
    sx={{
      minWidth: width,
      maxWidth: width,
      px: 1,
      display: "grid",
      placeItems: "center",
      textAlign: "center",
      bgcolor: T.accent,
      color: "#fff",
      fontSize: "0.78rem",
      fontWeight: 600,
      letterSpacing: "0.03em",
      lineHeight: 1.2,
      wordBreak: "break-word",
      transition: "background-color 0.15s ease",
    }}
  >
    {code}
  </Box>
);

// ── Grid tile ─────────────────────────────────────────────────
const DeptCard = ({ department, onClick }) => (
  <Box
    onClick={onClick}
    role="button"
    tabIndex={0}
    onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && onClick()}
    sx={{
      display: "flex",
      alignItems: "stretch",
      minHeight: 64,
      borderRadius: 2.5,
      overflow: "hidden",
      cursor: "pointer",
      bgcolor: "#fff",
      border: `1px solid ${T.accentBorder}`,
      transition: "background-color 0.15s ease, border-color 0.15s ease, box-shadow 0.15s ease",
      "&:hover, &:focus-visible": {
        outline: "none",
        bgcolor: T.rowHover,
        borderColor: T.accentMid,
        boxShadow: `0 4px 14px ${alpha(T.accent, 0.12)}`,
      },
      "&:hover .dept-code, &:focus-visible .dept-code": { bgcolor: T.accentDeep },
    }}
  >
    <CodeBlock code={department.code} />
    <Box sx={{ px: 1.5, py: 1, display: "flex", alignItems: "center", minWidth: 0 }}>
      <Typography
        title={department.description}
        sx={{
          fontSize: "0.76rem",
          lineHeight: 1.35,
          color: T.text,
          display: "-webkit-box",
          WebkitLineClamp: 2,
          WebkitBoxOrient: "vertical",
          overflow: "hidden",
          wordBreak: "break-word",
        }}
      >
        {department.description || "—"}
      </Typography>
    </Box>
  </Box>
);

// ── List row ──────────────────────────────────────────────────
const DeptRow = ({ department, index, onClick }) => (
  <Box
    onClick={onClick}
    role="button"
    tabIndex={0}
    onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && onClick()}
    sx={{
      display: "flex",
      alignItems: "stretch",
      minHeight: 44,
      mb: 0.75,
      borderRadius: 2,
      overflow: "hidden",
      cursor: "pointer",
      bgcolor: index % 2 === 0 ? T.rowEven : T.rowOdd,
      border: `1px solid ${T.accentBorder}`,
      transition: "background-color 0.13s ease, border-color 0.13s ease",
      "&:hover, &:focus-visible": {
        outline: "none",
        bgcolor: T.rowHover,
        borderColor: T.accentMid,
      },
      "&:hover .dept-code, &:focus-visible .dept-code": { bgcolor: T.accentDeep },
    }}
  >
    <CodeBlock code={department.code} width={96} />
    <Box sx={{ px: 2, py: 1, display: "flex", alignItems: "center", minWidth: 0 }}>
      <Typography sx={{ fontSize: "0.8rem", color: T.text }} noWrap>
        {department.description || "—"}
      </Typography>
    </Box>
  </Box>
);

// ════════════════════════════════════════════════════════════
// ── Main Component
// ════════════════════════════════════════════════════════════
const DepartmentTable = () => {
  const { settings } = useSystemSettings();
  const navigate = useNavigate();

  const [data, setData] = useState([]);
  const [newEntry, setNewEntry] = useState({ code: "", description: "" });
  const [editData, setEditData] = useState({});
  const [searchTerm, setSearchTerm] = useState("");
  const [loading, setLoading] = useState(false);
  const [successOpen, setSuccessOpen] = useState(false);
  const [successAction, setSuccessAction] = useState("");
  const [viewMode, setViewMode] = useState("grid");
  const [modalOpen, setModalOpen] = useState(false);
  const [selectedDepartment, setSelectedDepartment] = useState(null);
  const [isEditing, setIsEditing] = useState(false);
  const [originalDepartment, setOriginalDepartment] = useState(null);
  const [snackbar, setSnackbar] = useState({
    open: false,
    message: "",
    severity: "success",
  });

  const showSnackbar = (message, severity = "success") =>
    setSnackbar({ open: true, message, severity });

  const { hasAccess, loading: accessLoading } =
    usePageAccess("department-table");

  useEffect(() => {
    fetchData();
  }, []);

  usePayrollRealtimeRefresh(() => {
    fetchData();
  });

  const fetchData = async () => {
    try {
      const r = await axios.get(
        `${API_BASE_URL}/api/department-table`,
        getAuthHeaders(),
      );
      setData(Array.isArray(r.data) ? r.data : []);
    } catch (err) {
      console.error(err);
    }
  };

  const addEntry = async () => {
    if (!newEntry.code || !newEntry.description) {
      showSnackbar("Please fill in all required fields", "error");
      return;
    }
    setLoading(true);
    try {
      await axios.post(
        `${API_BASE_URL}/api/department-table`,
        newEntry,
        getAuthHeaders(),
      );
      setNewEntry({ code: "", description: "" });
      fetchData();
      setTimeout(() => {
        setLoading(false);
        setSuccessAction("adding");
        setSuccessOpen(true);
        setTimeout(() => setSuccessOpen(false), 2000);
      }, 300);
    } catch {
      setLoading(false);
      showSnackbar("Failed to add department. Please try again.", "error");
    }
  };

  const startEditing = (item) => {
    setSelectedDepartment(item);
    setOriginalDepartment({ ...item });
    setEditData({ code: item.code, description: item.description });
    setModalOpen(true);
    setIsEditing(false);
  };

  const handleCancelEdit = () => {
    setSelectedDepartment({ ...originalDepartment });
    setEditData({
      code: originalDepartment.code,
      description: originalDepartment.description,
    });
    setIsEditing(false);
  };

  const saveEdit = async () => {
    try {
      await axios.put(
        `${API_BASE_URL}/api/department-table/${selectedDepartment.id}`,
        editData,
        getAuthHeaders(),
      );
      setModalOpen(false);
      setSelectedDepartment(null);
      setOriginalDepartment(null);
      setIsEditing(false);
      fetchData();
      setSuccessAction("edit");
      setSuccessOpen(true);
      setTimeout(() => setSuccessOpen(false), 2000);
    } catch {
      showSnackbar("Failed to update department. Please try again.", "error");
    }
  };

  const deleteEntry = async (id) => {
    try {
      await axios.delete(
        `${API_BASE_URL}/api/department-table/${id}`,
        getAuthHeaders(),
      );
      setModalOpen(false);
      setSelectedDepartment(null);
      setOriginalDepartment(null);
      setIsEditing(false);
      fetchData();
      setSuccessAction("delete");
      setSuccessOpen(true);
      setTimeout(() => setSuccessOpen(false), 2000);
    } catch {
      showSnackbar("Failed to delete department. Please try again.", "error");
    }
  };

  const hasChanges = () =>
    editData.code !== originalDepartment?.code ||
    editData.description !== originalDepartment?.description;

  const filteredData = data.filter((d) => {
    const term = searchTerm.toLowerCase();
    return (
      (d.code?.toLowerCase() || "").includes(term) ||
      (d.description?.toLowerCase() || "").includes(term)
    );
  });

  // ── Access guards ────────────────────────────────────────────
  if (accessLoading)
    return (
      <Box
        sx={{
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          py: 8,
          fontFamily: T.font,
        }}
      >
        <CircularProgress sx={{ color: T.accent, mb: 2 }} />
        <Typography sx={{ color: T.accent, fontFamily: T.font }}>
          Loading access information…
        </Typography>
      </Box>
    );

  if (hasAccess === false)
    return (
      <AccessDenied
        title="Access Denied"
        message="You do not have permission to access Department Information. Contact your administrator to request access."
        returnPath="/admin-home"
        returnButtonText="Return to Home"
      />
    );

  return (
    <Fade in timeout={400}>
      <Box
        sx={{
          py: { xs: 1, md: 2 },
          mt: { xs: 0, md: -2 },
          mb: { xs: 1, md: 2 },
          width: "100vw",
          maxWidth: "100%",
          position: "relative",
          left: "63%",
          transform: "translateX(-61%)",
          px: { xs: 2, sm: 3, md: 6 },
          fontFamily: T.font,
          "& *": { fontFamily: T.font },
        }}
      >
        <LoadingOverlay open={loading} message="Processing department record…" />

        {/* ── Page Header ── */}
        <Box
          sx={{
            px: { xs: 2.5, md: 4 },
            pt: 3,
            pb: 7,
            bgcolor: T.accent,
            borderRadius: "16px",
            display: "flex",
            alignItems: "flex-start",
            justifyContent: "space-between",
            gap: 2,
            flexWrap: "wrap",
          }}
        >
          <Box>
            <Typography
              component="h1"
              sx={{
                fontSize: { xs: "1.3rem", md: "1.5rem" },
                fontWeight: 600,
                color: "#fff",
                lineHeight: 1.25,
              }}
            >
              Department Information Management
            </Typography>
            <Typography sx={{ fontSize: "0.8rem", color: "#e8c9c6", mt: 0.5 }}>
              Administrative panel · Add and manage department records
            </Typography>
          </Box>

          <Box sx={{ display: "flex", alignItems: "center", gap: 2 }}>
            <Box sx={{ textAlign: "right" }}>
              <Typography
                sx={{
                  fontSize: "2rem",
                  fontWeight: 600,
                  color: "#fff",
                  lineHeight: 1,
                }}
              >
                {data.length}
              </Typography>
              <Typography sx={{ fontSize: "0.72rem", color: "#e8c9c6" }}>
                {data.length === 1 ? "department" : "departments"}
              </Typography>
            </Box>
            <Tooltip title="Refresh data">
              <IconButton
                onClick={() => fetchData()}
                aria-label="Refresh data"
                sx={{
                  bgcolor: "rgba(255,255,255,0.14)",
                  color: "#fff",
                  width: 38,
                  height: 38,
                  "&:hover": { bgcolor: "rgba(255,255,255,0.26)" },
                }}
              >
                <Refresh sx={{ fontSize: 19 }} />
              </IconButton>
            </Tooltip>
          </Box>
        </Box>

        {/* ── Add bar (overlaps header) ── */}
        <SectionCard
          component="form"
          onSubmit={(e) => {
            e.preventDefault();
            addEntry();
          }}
          sx={{
            mx: { xs: 1.5, md: 3 },
            mt: -4.5,
            mb: 2.5,
            p: 1.5,
            display: "flex",
            alignItems: "center",
            gap: 1.25,
            flexWrap: "wrap",
            position: "relative",
          }}
        >
          <FieldInput
            value={newEntry.code}
            onChange={(e) => setNewEntry({ ...newEntry, code: e.target.value })}
            placeholder="Code, e.g. HR"
            size="small"
            required
            sx={{ flex: "1 1 140px" }}
            inputProps={{ "aria-label": "Department code" }}
            InputProps={{
              startAdornment: (
                <DomainIcon sx={{ color: T.accentMid, mr: 1, fontSize: 17 }} />
              ),
            }}
          />
          <FieldInput
            value={newEntry.description}
            onChange={(e) =>
              setNewEntry({ ...newEntry, description: e.target.value })
            }
            placeholder="Description, e.g. Human Resources"
            size="small"
            required
            sx={{ flex: "2 1 220px" }}
            inputProps={{ "aria-label": "Department description" }}
          />
          <AccentButton
            type="submit"
            variant="contained"
            disabled={loading}
            startIcon={
              loading ? (
                <CircularProgress size={14} color="inherit" />
              ) : (
                <AddIcon sx={{ fontSize: "17px !important" }} />
              )
            }
            sx={{
              height: 40,
              px: 2.5,
              flexShrink: 0,
              bgcolor: T.accent,
              color: "#fff",
              "&:hover": { bgcolor: T.accentDeep, boxShadow: "none" },
              "&:disabled": {
                bgcolor: `${alpha(T.accent, 0.4)} !important`,
                color: "#fff !important",
              },
            }}
          >
            {loading ? "Adding…" : "Add department"}
          </AccentButton>
        </SectionCard>

        {/* ── Records ── */}
        <SectionCard sx={{ display: "flex", flexDirection: "column" }}>
          {/* Toolbar */}
          <Box
            sx={{
              px: { xs: 2, md: 3 },
              py: 0.5,
              display: "flex",
              alignItems: "center",
              gap: 2,
              flexWrap: "wrap",
              borderBottom: `1px solid ${T.divider}`,
            }}
          >
            <Typography
              sx={{ fontSize: "0.92rem", fontWeight: 600, color: T.accentDeep }}
            >
              Department records
            </Typography>

            <Box
              sx={{
                px: 1.25,
                py: 0.25,
                borderRadius: 2,
                bgcolor: alpha(T.accent, 0.09),
              }}
            >
              <Typography
                sx={{ fontSize: "0.72rem", color: T.accent, fontWeight: 600 }}
              >
                {searchTerm.trim()
                  ? `${filteredData.length} of ${data.length}`
                  : `${data.length} total`}
              </Typography>
            </Box>

            <SearchInput
              variant="standard"
              placeholder="Search by code or description"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              sx={{ flex: "1 1 220px", minWidth: 180 }}
              inputProps={{ "aria-label": "Search departments" }}
              InputProps={{
                startAdornment: (
                  <SearchIcon sx={{ fontSize: 18, color: T.accent, mr: 1 }} />
                ),
              }}
            />

            <ToggleButtonGroup
              value={viewMode}
              exclusive
              onChange={(_, v) => v && setViewMode(v)}
              size="small"
              sx={{
                "& .MuiToggleButton-root": {
                  px: 1.1,
                  py: 0.5,
                  border: `1px solid ${T.accentBorder}`,
                  color: T.accentMid,
                  "&.Mui-selected": {
                    bgcolor: T.accent,
                    color: "#fff",
                    "&:hover": { bgcolor: T.accentDeep },
                  },
                },
              }}
            >
              <ToggleButton value="grid" aria-label="Grid view">
                <ViewModuleIcon sx={{ fontSize: 17 }} />
              </ToggleButton>
              <ToggleButton value="list" aria-label="List view">
                <ViewListIcon sx={{ fontSize: 17 }} />
              </ToggleButton>
            </ToggleButtonGroup>
          </Box>

          {/* Content */}
          <Box
            sx={{
              p: { xs: 1.5, md: 2.5 },
              bgcolor: T.page,
              minHeight: 320,
              maxHeight: "calc(100vh - 420px)",
              overflowY: "auto",
              ...scrollbarSx,
            }}
          >
            {filteredData.length === 0 ? (
              <Box sx={{ py: 8, textAlign: "center" }}>
                <Box
                  sx={{
                    width: 68,
                    height: 68,
                    borderRadius: "50%",
                    bgcolor: T.accentFaint,
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    mx: "auto",
                    mb: 2,
                  }}
                >
                  <DomainIcon sx={{ fontSize: 30, color: alpha(T.accent, 0.35) }} />
                </Box>
                <Typography
                  sx={{
                    fontSize: "0.9rem",
                    fontWeight: 600,
                    color: T.muted,
                    mb: 0.5,
                  }}
                >
                  {data.length === 0
                    ? "Add your first department"
                    : "No departments match your search"}
                </Typography>
                <Typography sx={{ fontSize: "0.78rem", color: T.faint }}>
                  {data.length === 0
                    ? "Enter a code and description in the bar above."
                    : "Try a different search term."}
                </Typography>
              </Box>
            ) : viewMode === "grid" ? (
              <Grid container spacing={1.5}>
                {filteredData.map((dept) => (
                  <Grid item xs={12} sm={6} md={4} xl={3} key={dept.id}>
                    <DeptCard
                      department={dept}
                      onClick={() => startEditing(dept)}
                    />
                  </Grid>
                ))}
              </Grid>
            ) : (
              <>
                <Box
                  sx={{
                    display: "flex",
                    gap: 2,
                    px: 1.5,
                    pb: 1,
                    color: T.accentMid,
                    fontSize: "0.72rem",
                    fontWeight: 600,
                  }}
                >
                  <Box sx={{ minWidth: 96 - 12 }}>Code</Box>
                  <Box>Description</Box>
                </Box>
                {filteredData.map((dept, i) => (
                  <DeptRow
                    key={dept.id}
                    department={dept}
                    index={i}
                    onClick={() => startEditing(dept)}
                  />
                ))}
              </>
            )}
          </Box>
        </SectionCard>

        {/* ── Edit Modal ── */}
        <Modal
          open={modalOpen}
          onClose={() => setModalOpen(false)}
          sx={{
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            p: 2,
          }}
        >
          <Fade in={modalOpen}>
            <Box
              sx={{
                width: "95%",
                maxWidth: 560,
                borderRadius: 3,
                overflow: "hidden",
                boxShadow: "0 24px 64px rgba(0,0,0,0.22)",
                outline: "none",
                bgcolor: T.surface,
                display: "flex",
                flexDirection: "column",
                fontFamily: T.font,
                "& *": { fontFamily: T.font },
              }}
            >
              {selectedDepartment && (
                <>
                  {/* Modal header */}
                  <Box
                    sx={{
                      px: 3,
                      py: 2.25,
                      bgcolor: T.accentDeep,
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: 2,
                    }}
                  >
                    <Box sx={{ display: "flex", alignItems: "stretch", gap: 1.75 }}>
                      <Box
                        sx={{
                          minWidth: 56,
                          px: 1,
                          borderRadius: 2,
                          bgcolor: T.accent,
                          color: "#fff",
                          display: "grid",
                          placeItems: "center",
                          fontSize: "0.8rem",
                          fontWeight: 600,
                          textAlign: "center",
                          wordBreak: "break-word",
                        }}
                      >
                        {selectedDepartment.code}
                      </Box>
                      <Box sx={{ py: 0.25 }}>
                        <Typography
                          sx={{
                            fontSize: "1rem",
                            fontWeight: 600,
                            color: "#fff",
                            lineHeight: 1.25,
                          }}
                        >
                          {isEditing ? "Edit department" : "Department details"}
                        </Typography>
                        <Typography
                          sx={{ fontSize: "0.74rem", color: "#e8c9c6", mt: 0.25 }}
                        >
                          {isEditing
                            ? "Update the code or description"
                            : "Review or change this record"}
                        </Typography>
                      </Box>
                    </Box>
                    <IconButton
                      onClick={() => setModalOpen(false)}
                      size="small"
                      aria-label="Close"
                      sx={{
                        color: "rgba(255,255,255,0.8)",
                        "&:hover": { bgcolor: "rgba(255,255,255,0.14)" },
                      }}
                    >
                      <Close sx={{ fontSize: 18 }} />
                    </IconButton>
                  </Box>

                  {/* Modal body */}
                  <Box sx={{ p: 3, ...scrollbarSx }}>
                    <Grid container spacing={2.5}>
                      <Grid item xs={12} sm={5}>
                        <Typography
                          sx={{
                            fontSize: "0.75rem",
                            fontWeight: 500,
                            color: T.accentMid,
                            mb: 0.75,
                          }}
                        >
                          Department code
                        </Typography>
                        {isEditing ? (
                          <FieldInput
                            value={editData.code}
                            onChange={(e) =>
                              setEditData({ ...editData, code: e.target.value })
                            }
                            fullWidth
                            size="small"
                          />
                        ) : (
                          <Typography
                            sx={{
                              fontSize: "0.95rem",
                              fontWeight: 600,
                              color: T.text,
                              wordBreak: "break-word",
                            }}
                          >
                            {selectedDepartment.code}
                          </Typography>
                        )}
                      </Grid>

                      <Grid item xs={12} sm={7}>
                        <Typography
                          sx={{
                            fontSize: "0.75rem",
                            fontWeight: 500,
                            color: T.accentMid,
                            mb: 0.75,
                          }}
                        >
                          Description
                        </Typography>
                        {isEditing ? (
                          <FieldInput
                            value={editData.description}
                            onChange={(e) =>
                              setEditData({
                                ...editData,
                                description: e.target.value,
                              })
                            }
                            fullWidth
                            size="small"
                          />
                        ) : (
                          <Typography
                            sx={{
                              fontSize: "0.95rem",
                              fontWeight: 500,
                              color: T.text,
                              wordBreak: "break-word",
                            }}
                          >
                            {selectedDepartment.description || "—"}
                          </Typography>
                        )}
                      </Grid>
                    </Grid>
                  </Box>

                  {/* Modal footer */}
                  <Box
                    sx={{
                      px: 3,
                      py: 2,
                      borderTop: `1px solid ${T.divider}`,
                      display: "flex",
                      justifyContent: "flex-end",
                      gap: 1.5,
                      bgcolor: T.page,
                    }}
                  >
                    {!isEditing ? (
                      <>
                        <AccentButton
                          onClick={() => deleteEntry(selectedDepartment.id)}
                          variant="outlined"
                          startIcon={
                            <DeleteIcon sx={{ fontSize: "15px !important" }} />
                          }
                          sx={{
                            borderColor: "#e57373",
                            color: "#c62828",
                            "&:hover": {
                              bgcolor: "rgba(198,40,40,0.06)",
                              borderColor: "#c62828",
                              boxShadow: "none",
                            },
                          }}
                        >
                          Delete
                        </AccentButton>
                        <AccentButton
                          onClick={() => setIsEditing(true)}
                          variant="contained"
                          startIcon={
                            <EditIcon sx={{ fontSize: "15px !important" }} />
                          }
                          sx={{
                            bgcolor: T.accent,
                            color: "#fff",
                            "&:hover": { bgcolor: T.accentDeep, boxShadow: "none" },
                          }}
                        >
                          Edit
                        </AccentButton>
                      </>
                    ) : (
                      <>
                        <AccentButton
                          onClick={handleCancelEdit}
                          variant="outlined"
                          startIcon={
                            <CancelIcon sx={{ fontSize: "15px !important" }} />
                          }
                          sx={{
                            borderColor: T.accentBorder,
                            color: T.muted,
                            "&:hover": {
                              bgcolor: T.accentFaint,
                              borderColor: T.accent,
                              color: T.accent,
                              boxShadow: "none",
                            },
                          }}
                        >
                          Cancel
                        </AccentButton>
                        <AccentButton
                          onClick={saveEdit}
                          variant="contained"
                          startIcon={
                            <SaveIcon sx={{ fontSize: "15px !important" }} />
                          }
                          disabled={!hasChanges()}
                          sx={{
                            bgcolor: T.accent,
                            color: "#fff",
                            "&:hover": { bgcolor: T.accentDeep, boxShadow: "none" },
                            "&:disabled": {
                              bgcolor: `${alpha(T.accent, 0.35)} !important`,
                              color: "#fff !important",
                            },
                          }}
                        >
                          Save changes
                        </AccentButton>
                      </>
                    )}
                  </Box>
                </>
              )}
            </Box>
          </Fade>
        </Modal>

        <SuccessfulOverlay
          open={successOpen}
          action={successAction}
          onClose={() => setSuccessOpen(false)}
        />

        <Snackbar
          open={snackbar.open}
          autoHideDuration={4000}
          onClose={() => setSnackbar({ ...snackbar, open: false })}
          anchorOrigin={{ vertical: "bottom", horizontal: "right" }}
        >
          <Alert
            onClose={() => setSnackbar({ ...snackbar, open: false })}
            severity={snackbar.severity}
            sx={{ width: "100%", borderRadius: 2, fontFamily: T.font }}
          >
            {snackbar.message}
          </Alert>
        </Snackbar>
      </Box>
    </Fade>
  );
};

export default DepartmentTable;