import { useState, useEffect, useCallback } from 'react';
import axios from 'axios';
import API_BASE_URL from '../apiConfig';
import { getAuthHeaders, getUserInfo } from '../utils/auth';
import { logDownloadAudit } from '../utils/auditOutput';
import { loadFormulas, calculateAllFields } from '../utils/payrollCalculator';

const FORMULAS_URL = `${API_BASE_URL}/api/payroll-formulas`;
const EXPORT_URL = `${API_BASE_URL}/PayrollExportRoute`;

// Who may configure what. The backend enforces the same roles on every route.
const FORMULA_ROLES = ['superadmin', 'technical'];
const TEMPLATE_ROLES = ['technical'];

const dataOf = (response) => response.data;

const loadLayout = () => axios.get(`${EXPORT_URL}/appendix33-layout`, getAuthHeaders()).then(dataOf);
const saveLayout = (layout) => axios.put(`${EXPORT_URL}/appendix33-layout`, layout, getAuthHeaders()).then(dataOf);
const resetLayout = () => axios.post(`${EXPORT_URL}/appendix33-layout/reset`, {}, getAuthHeaders()).then(dataOf);

const uploadTemplate = (file, activate) => {
  const form = new FormData();
  form.append('file', file);
  form.append('name', file.name.replace(/\.xlsm$/i, ''));
  form.append('activate', activate ? 'true' : 'false');
  return axios
    .post(`${EXPORT_URL}/appendix33-template`, form, getAuthHeaders({ includeContentType: false }))
    .then(dataOf);
};

const activateTemplate = (id) =>
  axios.post(`${EXPORT_URL}/appendix33-templates/${id}/activate`, {}, getAuthHeaders()).then(dataOf);

const deleteTemplate = (id) =>
  axios.delete(`${EXPORT_URL}/appendix33-templates/${id}`, getAuthHeaders()).then(dataOf);

/** Saves a blank copy of a template, or of the one in use when no id is given. */
const downloadTemplate = async (id) => {
  const url = id ? `${EXPORT_URL}/appendix33-templates/${id}/download` : `${EXPORT_URL}/appendix33-template`;
  const res = await axios.get(url, { ...getAuthHeaders(), responseType: 'blob' });
  const match = /filename="?([^";]+)"?/.exec(res.headers['content-disposition'] || '');
  const objectUrl = window.URL.createObjectURL(new Blob([res.data]));
  const link = document.createElement('a');
  link.href = objectUrl;
  link.download = match ? match[1] : 'EARIST_Appendix33.xlsm';
  logDownloadAudit({ module: 'Payroll', item: 'Appendix 33 Template', format: 'Excel', fileName: link.download });
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.URL.revokeObjectURL(objectUrl);
};

const loadTemplateCheck = () => axios.get(`${FORMULAS_URL}/template-check`, getAuthHeaders()).then(dataOf);
const loadTemplateView = () => axios.get(`${FORMULAS_URL}/template-view`, getAuthHeaders()).then(dataOf);

/** Saves the formula the template check proposes. */
const applyTemplateFormula = (item) =>
  item.hasRow
    ? axios.put(
        `${FORMULAS_URL}/${item.key}`,
        { formula_expression: item.proposedExpression, is_active: true },
        getAuthHeaders(),
      )
    : axios.post(
        FORMULAS_URL,
        {
          formula_key: item.key,
          formula_expression: item.proposedExpression,
          description: 'Added from the Appendix 33 template check',
        },
        getAuthHeaders(),
      );

/** Payroll template configuration, and what the signed-in role may do with it. */
export function usePayrollConfig() {
  const role = String(getUserInfo()?.role || '').toLowerCase();
  return {
    canManageFormulas: FORMULA_ROLES.includes(role),
    canManageTemplates: TEMPLATE_ROLES.includes(role),
    loadLayout,
    saveLayout,
    resetLayout,
    uploadTemplate,
    activateTemplate,
    deleteTemplate,
    downloadTemplate,
    loadTemplateCheck,
    loadTemplateView,
    applyTemplateFormula,
  };
}

/**
 * Custom hook for managing payroll formulas
 * Fetches formulas from API and provides calculation functions
 */
export function usePayrollFormulas() {
  const [formulas, setFormulas] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  /**
   * Fetch formulas from API
   */
  const fetchFormulas = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const fetchedFormulas = await loadFormulas();
      setFormulas(fetchedFormulas);
    } catch (err) {
      console.error('Error fetching formulas:', err);
      setError(err.message || 'Failed to load formulas');
      setFormulas([]);
    } finally {
      setLoading(false);
    }
  }, []);

  /**
   * Calculate payroll fields for an employee
   * @param {object} item - Employee payroll data
   * @returns {object} - Employee data with calculated fields
   */
  const calculatePayroll = useCallback(
    (item) => {
      if (!item) {
        return null;
      }

      if (formulas.length === 0) {
        console.warn('No formulas loaded, returning original item');
        return item;
      }

      return calculateAllFields(item, formulas);
    },
    [formulas]
  );

  /**
   * Refresh formulas from API
   */
  const refreshFormulas = useCallback(() => {
    return fetchFormulas();
  }, [fetchFormulas]);

  // Load formulas on mount
  useEffect(() => {
    fetchFormulas();
  }, [fetchFormulas]);

  return {
    formulas,
    loading,
    error,
    calculatePayroll,
    refreshFormulas,
  };
}

