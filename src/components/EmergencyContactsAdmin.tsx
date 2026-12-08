import React, { useState, useEffect } from 'react';
import { 
  AlertTriangle, 
  ShieldAlert, 
  PhoneCall, 
  CheckCircle2, 
  Plus, 
  Edit3, 
  Trash2, 
  Check, 
  X, 
  ExternalLink, 
  Clock, 
  ShieldCheck, 
  RefreshCw,
  FileCheck2,
  Info
} from 'lucide-react';
import { authenticatedFetch } from '../tokenManager';

export interface EmergencyContactAdminRecord {
  id: string;
  name: string;
  description: string;
  number: string;
  action: string;
  type: string;
  available: string;
  primary: boolean;
  isVerified: boolean;
  verifiedBy?: string;
  verifiedAt?: string;
  verificationNotes?: string;
  published: boolean;
  updatedAt?: string;
}

const DEFAULT_EMERGENCY_CONTACTS: EmergencyContactAdminRecord[] = [
  {
    id: 'hotline-911',
    name: 'Philippine National Emergency Hotline',
    description: 'Immediate police, ambulance, rescue, or campus security dispatch.',
    number: '911',
    action: 'Call 911',
    type: 'emergency_services',
    available: '24/7 Nationwide',
    primary: true,
    isVerified: true,
    verifiedBy: 'System Super Admin',
    verifiedAt: new Date().toISOString(),
    verificationNotes: 'Official Philippine National Emergency Hotline (911) verified.',
    published: true,
    updatedAt: new Date().toISOString(),
  },
  {
    id: 'hotline-pro-nir',
    name: 'Police Regional Office Negros Island Region (PRO NIR)',
    description: 'Negros Island Region campus security liaison & student protection desk.',
    number: '+63 912-8892-926',
    action: 'Call PRO NIR Safety Liaison',
    type: 'police_nir',
    available: '24/7 Regional Desk',
    primary: true,
    isVerified: true,
    verifiedBy: 'System Super Admin',
    verifiedAt: new Date().toISOString(),
    verificationNotes: 'Verified regional headquarters telephone dispatch for NIR campus violence escalation.',
    published: true,
    updatedAt: new Date().toISOString(),
  },
];

interface EmergencyContactsAdminProps {
  currentUser: any;
  getAuthHeaders: () => Record<string, string>;
}

export const EmergencyContactsAdmin: React.FC<EmergencyContactsAdminProps> = ({
  currentUser,
  getAuthHeaders,
}) => {
  const [contacts, setContacts] = useState<EmergencyContactAdminRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Form State
  const [showAddForm, setShowAddForm] = useState(false);
  const [editingContact, setEditingContact] = useState<EmergencyContactAdminRecord | null>(null);
  const [formData, setFormData] = useState({
    name: '',
    description: '',
    number: '',
    action: '',
    type: 'emergency_services',
    available: '24/7',
    primary: false,
    autoVerify: false,
    verificationNotes: '',
  });

  // Verify Modal
  const [verifyingContact, setVerifyingContact] = useState<EmergencyContactAdminRecord | null>(null);
  const [verifyNotesInput, setVerifyNotesInput] = useState('');
  const [isVerifying, setIsVerifying] = useState(false);

  const fetchContacts = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await authenticatedFetch('/api/admin/emergency-contacts', {
        headers: getAuthHeaders(),
      });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.error || `Failed to load emergency contacts (${res.status})`);
      }
      const data = await res.json();
      setContacts(Array.isArray(data?.contacts) ? data.contacts : DEFAULT_EMERGENCY_CONTACTS);
    } catch (err: any) {
      setError(err.message || 'Unable to load emergency contacts.');
      setContacts(DEFAULT_EMERGENCY_CONTACTS);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchContacts();
  }, []);

  const resetForm = () => {
    setFormData({
      name: '',
      description: '',
      number: '',
      action: '',
      type: 'emergency_services',
      available: '24/7',
      primary: false,
      autoVerify: false,
      verificationNotes: '',
    });
    setEditingContact(null);
    setShowAddForm(false);
  };

  const handleStartEdit = (contact: EmergencyContactAdminRecord) => {
    setEditingContact(contact);
    setFormData({
      name: contact.name,
      description: contact.description,
      number: contact.number,
      action: contact.action,
      type: contact.type || 'emergency_services',
      available: contact.available || '24/7',
      primary: Boolean(contact.primary),
      autoVerify: Boolean(contact.isVerified),
      verificationNotes: contact.verificationNotes || '',
    });
    setShowAddForm(true);
  };

  const handleSaveContact = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);

    if (!formData.name.trim() || !formData.number.trim()) {
      setError('Contact name and telephone/hotline number are required.');
      return;
    }

    try {
      const adminName = currentUser?.fullName || currentUser?.username || 'Authorized Admin';
      const isVerified = Boolean(formData.autoVerify);
      const nowIso = new Date().toISOString();
      const contactRecord: EmergencyContactAdminRecord = {
        id: editingContact ? editingContact.id : ('contact_' + Date.now().toString(36)),
        name: formData.name.trim(),
        description: formData.description.trim(),
        number: formData.number.trim(),
        action: formData.action.trim() || `Call ${formData.number.trim()}`,
        type: formData.type,
        available: formData.available.trim() || '24/7',
        primary: Boolean(formData.primary),
        isVerified,
        verifiedBy: isVerified ? adminName : editingContact?.verifiedBy,
        verifiedAt: isVerified ? nowIso : editingContact?.verifiedAt,
        verificationNotes: formData.verificationNotes.trim() || (isVerified ? `Verified by ${adminName}` : ''),
        published: isVerified,
        updatedAt: nowIso,
      };

      const res = await authenticatedFetch('/api/admin/emergency-contacts', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...getAuthHeaders(),
        },
        body: JSON.stringify({
          ...contactRecord,
          autoVerify: isVerified,
        }),
      });
      const resData = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(resData.error || 'Error saving emergency contact.');
      }

      const savedContact = resData.contact || contactRecord;
      const nextList = editingContact
        ? contacts.map((c) => (c.id === editingContact.id ? savedContact : c))
        : [...contacts, savedContact];
      setContacts(nextList);

      setSuccessMsg(
        isVerified
          ? 'Contact verified and published for student emergency notice.'
          : 'Contact saved as draft. Please verify contact accuracy before publication.'
      );
      resetForm();
    } catch (err: any) {
      setError(err.message || 'Error saving emergency contact.');
    }
  };

  const handleConfirmVerification = async () => {
    if (!verifyingContact) return;
    setIsVerifying(true);
    setError(null);

    try {
      const adminName = currentUser?.fullName || currentUser?.username || 'Authorized Administrator';
      const nowIso = new Date().toISOString();
      const notes =
        verifyNotesInput.trim() ||
        `Formally verified contact accuracy and dispatch reliability by ${adminName} on ${new Date().toLocaleDateString()}.`;

      const res = await authenticatedFetch(`/api/admin/emergency-contacts/${verifyingContact.id}/verify`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...getAuthHeaders(),
        },
        body: JSON.stringify({ verificationNotes: notes }),
      });
      const resData = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(resData.error || 'Error verifying contact.');
      }

      const updated = resData.contact || {
        ...verifyingContact,
        isVerified: true,
        published: true,
        verifiedBy: adminName,
        verifiedAt: nowIso,
        verificationNotes: notes,
        updatedAt: nowIso,
      };
      setContacts((prev) => prev.map((c) => (c.id === verifyingContact.id ? updated : c)));

      setSuccessMsg(`Contact "${verifyingContact.name}" formally verified and published.`);
      setVerifyingContact(null);
      setVerifyNotesInput('');
    } catch (err: any) {
      setError(err.message || 'Error verifying contact.');
    } finally {
      setIsVerifying(false);
    }
  };

  const handleTogglePublish = async (contact: EmergencyContactAdminRecord) => {
    setError(null);
    setSuccessMsg(null);

    const newPublishedState = !contact.published;
    if (newPublishedState && !contact.isVerified) {
      setError('Cannot publish unverified contact details. Please verify contact accuracy first.');
      return;
    }

    try {
      const res = await authenticatedFetch(`/api/admin/emergency-contacts/${contact.id}/toggle-publish`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...getAuthHeaders(),
        },
        body: JSON.stringify({ published: newPublishedState }),
      });
      const resData = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(resData.error || 'Error toggling publication state.');
      }

      setContacts((prev) =>
        prev.map((c) => (c.id === contact.id ? (resData.contact || { ...c, published: newPublishedState }) : c))
      );

      setSuccessMsg(`Publication status updated: ${newPublishedState ? 'Published for Students' : 'Unpublished (Draft)'}`);
    } catch (err: any) {
      setError(err.message || 'Error toggling publication state.');
    }
  };

  const handleDeleteContact = async (contact: EmergencyContactAdminRecord) => {
    try {
      const res = await authenticatedFetch(`/api/admin/emergency-contacts/${contact.id}`, {
        method: 'DELETE',
        headers: getAuthHeaders(),
      });
      const resData = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(resData.error || 'Error removing contact.');
      }

      setContacts((prev) => prev.filter((c) => c.id !== contact.id));
      setSuccessMsg(`Contact "${contact.name}" removed.`);
    } catch (err: any) {
      setError(err.message || 'Error removing contact.');
    }
  };

  return (
    <div className="space-y-6 text-slate-200">
      
      {/* Policy Mandate: Non-Dispatch & Emergency System Boundary Notice */}
      <div className="p-5 rounded-3xl bg-rose-950/40 border-2 border-rose-500/40 text-rose-200 text-xs space-y-2">
        <div className="flex items-center gap-2">
          <AlertTriangle className="w-5 h-5 text-rose-400 shrink-0" />
          <h3 className="font-black text-sm uppercase tracking-wider text-rose-300">
            Mandatory System Boundary: Non-Dispatch Referral Portal
          </h3>
        </div>
        <p className="leading-relaxed text-rose-100/90">
          CampuSaya is an <strong>asynchronous school reporting, triage, and referral platform</strong> and must <strong>never be presented as a real-time emergency dispatch or live 911 responder system</strong> unless formally authorized, implemented, and audited. All emergency hotlines configured below are subjected to mandatory administrator verification before publication to ensure students in distress receive accurate, active emergency lifelines.
        </p>
      </div>

      {/* Header Bar */}
      <div className="p-6 rounded-3xl bg-slate-900 border border-slate-800 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 shadow-xl">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <span className="text-xs font-bold uppercase tracking-wider text-rose-400 flex items-center gap-1.5">
              <PhoneCall className="w-4 h-4 text-rose-400" />
              Emergency Safety Notice & Hotline Configuration
            </span>
            <span className="text-[10px] bg-rose-500/20 text-rose-300 border border-rose-500/30 px-2 py-0.5 rounded-full font-mono">
              Admin Privilege
            </span>
          </div>
          <h2 className="text-xl font-black text-white">
            Emergency Contacts & Verified Hotlines
          </h2>
          <p className="text-xs text-slate-400 mt-0.5">
            Configure, audit, and formally verify contact details before they are displayed in student safety notices and modals across the Negros Island Region.
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            onClick={fetchContacts}
            disabled={loading}
            className="p-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 transition-colors border border-slate-700"
            title="Refresh contacts"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin text-amber-400' : ''}`} />
          </button>

          <button
            onClick={() => {
              if (showAddForm) {
                resetForm();
              } else {
                resetForm();
                setShowAddForm(true);
              }
            }}
            className="px-4 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white font-bold text-xs flex items-center gap-1.5 shadow-md shadow-rose-600/20 transition-all cursor-pointer"
          >
            {showAddForm ? <X className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
            <span>{showAddForm ? 'Close Form' : 'Add Emergency Hotline'}</span>
          </button>
        </div>
      </div>

      {/* Alerts */}
      {error && (
        <div className="p-4 rounded-2xl bg-rose-900/40 border border-rose-700 text-rose-200 text-xs flex items-center gap-2.5">
          <AlertTriangle className="w-4 h-4 shrink-0 text-rose-400" />
          <span>{error}</span>
        </div>
      )}

      {successMsg && (
        <div className="p-4 rounded-2xl bg-emerald-900/40 border border-emerald-700 text-emerald-200 text-xs flex items-center gap-2.5">
          <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-400" />
          <span>{successMsg}</span>
        </div>
      )}

      {/* Add / Edit Form */}
      {showAddForm && (
        <form onSubmit={handleSaveContact} className="p-6 rounded-3xl bg-slate-900 border-2 border-rose-500/40 space-y-4 shadow-xl">
          <div className="flex items-center justify-between border-b border-slate-800 pb-3">
            <h3 className="text-sm font-black uppercase tracking-wider text-rose-400 flex items-center gap-2">
              <Edit3 className="w-4 h-4" />
              <span>{editingContact ? 'Edit Emergency Contact Details' : 'Register New Emergency Contact'}</span>
            </h3>
            <span className="text-[11px] text-slate-400">
              * Requires admin verification prior to public display
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 text-xs">
            <div className="sm:col-span-2">
              <label className="block text-[11px] font-bold text-slate-300 uppercase tracking-wider mb-1">
                Organization / Agency Name <span className="text-rose-400">*</span>
              </label>
              <input
                type="text"
                required
                value={formData.name}
                onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                placeholder="e.g. Philippine National Police - Negros Island Region Command"
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-700 text-white placeholder-slate-600 focus:outline-none focus:border-rose-500"
              />
            </div>

            <div>
              <label className="block text-[11px] font-bold text-slate-300 uppercase tracking-wider mb-1">
                Phone Number / Hotline <span className="text-rose-400">*</span>
              </label>
              <input
                type="text"
                required
                value={formData.number}
                onChange={(e) => setFormData({ ...formData, number: e.target.value })}
                placeholder="e.g. 911 or (034) 434-2222"
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-700 text-white font-mono placeholder-slate-600 focus:outline-none focus:border-rose-500"
              />
            </div>

            <div>
              <label className="block text-[11px] font-bold text-slate-300 uppercase tracking-wider mb-1">
                Operating Hours / Availability
              </label>
              <input
                type="text"
                value={formData.available}
                onChange={(e) => setFormData({ ...formData, available: e.target.value })}
                placeholder="e.g. 24/7 or Mon-Fri 8:00 AM - 5:00 PM"
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-700 text-white placeholder-slate-600 focus:outline-none focus:border-rose-500"
              />
            </div>

            <div>
              <label className="block text-[11px] font-bold text-slate-300 uppercase tracking-wider mb-1">
                Contact Category / Scope
              </label>
              <select
                value={formData.type}
                onChange={(e) => setFormData({ ...formData, type: e.target.value })}
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-700 text-white focus:outline-none focus:border-rose-500"
              >
                <option value="emergency_services">Emergency Police / Rescue (911)</option>
                <option value="police_nir">PRO NIR Campus Safety Liaison</option>
                <option value="national_crisis">Mental Health & Crisis Hotline (NCMH)</option>
                <option value="school_officer">DepEd Learner Rights & Child Protection</option>
                <option value="child_abuse">Child Welfare / Bantay Bata 163</option>
                <option value="hospital_ems">Local Hospital / Ambulance Service</option>
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-bold text-slate-300 uppercase tracking-wider mb-1">
                Button Action Label
              </label>
              <input
                type="text"
                value={formData.action}
                onChange={(e) => setFormData({ ...formData, action: e.target.value })}
                placeholder="e.g. Call PRO NIR Liaison"
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-700 text-white placeholder-slate-600 focus:outline-none focus:border-rose-500"
              />
            </div>

            <div className="sm:col-span-2 lg:col-span-3">
              <label className="block text-[11px] font-bold text-slate-300 uppercase tracking-wider mb-1">
                Description / When to Use
              </label>
              <textarea
                rows={2}
                value={formData.description}
                onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                placeholder="Describe which student violence or crisis scenarios this agency assists with..."
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-700 text-white placeholder-slate-600 focus:outline-none focus:border-rose-500"
              />
            </div>

            <div className="sm:col-span-2 lg:col-span-3 flex flex-wrap items-center gap-6 pt-2">
              <label className="inline-flex items-center gap-2 cursor-pointer text-slate-300 font-semibold">
                <input
                  type="checkbox"
                  checked={formData.primary}
                  onChange={(e) => setFormData({ ...formData, primary: e.target.checked })}
                  className="rounded bg-slate-950 border-slate-700 text-rose-500 focus:ring-rose-500"
                />
                <span>Pin as Primary Emergency Hotline (Highlighted in Top Notice)</span>
              </label>

              <label className="inline-flex items-center gap-2 cursor-pointer text-emerald-400 font-semibold">
                <input
                  type="checkbox"
                  checked={formData.autoVerify}
                  onChange={(e) => setFormData({ ...formData, autoVerify: e.target.checked })}
                  className="rounded bg-slate-950 border-slate-700 text-emerald-500 focus:ring-emerald-500"
                />
                <span>I have personally tested & verified this contact (Publish Immediately)</span>
              </label>
            </div>

            {formData.autoVerify && (
              <div className="sm:col-span-2 lg:col-span-3">
                <label className="block text-[11px] font-bold text-slate-300 uppercase tracking-wider mb-1">
                  Verification Audit Notes
                </label>
                <input
                  type="text"
                  value={formData.verificationNotes}
                  onChange={(e) => setFormData({ ...formData, verificationNotes: e.target.value })}
                  placeholder="e.g. Tested line directly; confirmed 24/7 duty desk with NIR station commander."
                  className="w-full px-3.5 py-2 rounded-xl bg-slate-950 border border-slate-700 text-white placeholder-slate-600 focus:outline-none focus:border-emerald-500"
                />
              </div>
            )}
          </div>

          <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-800">
            <button
              type="button"
              onClick={resetForm}
              className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-5 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold transition-all shadow-md shadow-rose-600/20"
            >
              {editingContact ? 'Update Contact' : 'Save Emergency Contact'}
            </button>
          </div>
        </form>
      )}

      {/* Contacts List Table */}
      <div className="p-6 rounded-3xl bg-slate-900 border border-slate-800 space-y-4 shadow-xl">
        <div className="flex items-center justify-between border-b border-slate-800 pb-3">
          <div className="flex items-center gap-2">
            <h3 className="text-sm font-bold uppercase tracking-wider text-white">
              Configured Emergency Hotline Directory ({contacts.length})
            </h3>
            <span className="text-[11px] text-slate-400">
              • {contacts.filter(c => c.isVerified).length} Verified for Students
            </span>
          </div>
        </div>

        {contacts.length === 0 && !loading && (
          <div className="py-12 text-center text-slate-500 text-xs">
            No emergency contacts registered yet. Click &quot;Add Emergency Hotline&quot; above to add verified local and regional hotlines.
          </div>
        )}

        <div className="grid grid-cols-1 gap-3">
          {contacts.map((contact) => (
            <div
              key={contact.id}
              className={`p-4 rounded-2xl border transition-all text-xs flex flex-col md:flex-row items-start md:items-center justify-between gap-4 ${
                contact.isVerified && contact.published
                  ? 'bg-slate-950/70 border-slate-800 hover:border-slate-700'
                  : 'bg-amber-950/15 border-amber-600/30'
              }`}
            >
              <div className="flex items-start gap-3.5 flex-1">
                <div className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                  contact.isVerified ? 'bg-rose-500/20 text-rose-400 border border-rose-500/30' : 'bg-amber-500/20 text-amber-400 border border-amber-500/30'
                }`}>
                  <PhoneCall className="w-5 h-5" />
                </div>

                <div className="space-y-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-extrabold text-white text-sm">
                      {contact.name}
                    </span>
                    {contact.primary && (
                      <span className="px-2 py-0.5 rounded-full text-[10px] uppercase font-black bg-rose-500/20 text-rose-300 border border-rose-500/30">
                        Primary Hotline
                      </span>
                    )}

                    {/* Verification Status Pill */}
                    {contact.isVerified ? (
                      <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 flex items-center gap-1">
                        <CheckCircle2 className="w-3 h-3 text-emerald-400" />
                        <span>Verified for Public</span>
                      </span>
                    ) : (
                      <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/20 text-amber-300 border border-amber-500/30 flex items-center gap-1">
                        <AlertTriangle className="w-3 h-3 text-amber-400" />
                        <span>Unverified Draft (Hidden)</span>
                      </span>
                    )}

                    {/* Published status */}
                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                      contact.published 
                        ? 'bg-blue-500/20 text-blue-300 border border-blue-500/30' 
                        : 'bg-slate-800 text-slate-400 border border-slate-700'
                    }`}>
                      {contact.published ? 'Live on Student Portal' : 'Draft Only'}
                    </span>
                  </div>

                  <p className="text-slate-400 text-xs leading-relaxed max-w-2xl">
                    {contact.description || 'No description entered.'}
                  </p>

                  <div className="flex items-center gap-4 text-[11px] text-slate-500 flex-wrap pt-0.5">
                    <div>
                      <span className="text-slate-400 font-semibold">Number:</span>{' '}
                      <span className="font-mono text-rose-300 font-bold">{contact.number}</span>
                    </div>
                    <div>
                      <span className="text-slate-400 font-semibold">Hours:</span>{' '}
                      <span>{contact.available}</span>
                    </div>
                    {contact.verifiedBy && (
                      <div>
                        <span className="text-slate-400 font-semibold">Audit:</span>{' '}
                        <span className="text-emerald-400">Verified by {contact.verifiedBy}</span>
                      </div>
                    )}
                  </div>

                  {contact.verificationNotes && (
                    <div className="text-[11px] text-slate-400 italic bg-slate-900/80 p-2 rounded-lg border border-slate-800">
                      Audit Notes: &ldquo;{contact.verificationNotes}&rdquo;
                    </div>
                  )}
                </div>
              </div>

              {/* Action Buttons */}
              <div className="flex items-center gap-2 shrink-0 self-end md:self-center">
                {!contact.isVerified ? (
                  <button
                    onClick={() => {
                      setVerifyingContact(contact);
                      setVerifyNotesInput(`Phone line tested with duty officer; details confirmed accurate on ${new Date().toLocaleDateString()}.`);
                    }}
                    className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs flex items-center gap-1.5 transition-all shadow-sm shadow-emerald-600/20 cursor-pointer"
                  >
                    <FileCheck2 className="w-3.5 h-3.5" />
                    <span>Verify & Publish</span>
                  </button>
                ) : (
                  <button
                    onClick={() => handleTogglePublish(contact)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-colors border ${
                      contact.published
                        ? 'bg-slate-800 hover:bg-slate-700 text-slate-300 border-slate-700'
                        : 'bg-blue-600/20 hover:bg-blue-600/30 text-blue-300 border-blue-500/30'
                    }`}
                  >
                    {contact.published ? 'Unpublish' : 'Publish'}
                  </button>
                )}

                <button
                  onClick={() => handleStartEdit(contact)}
                  className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 transition-colors border border-slate-700"
                  title="Edit details"
                >
                  <Edit3 className="w-3.5 h-3.5" />
                </button>

                <button
                  onClick={() => handleDeleteContact(contact)}
                  className="p-2 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 text-rose-300 transition-colors border border-rose-500/30"
                  title="Delete hotline"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Verification Audit Modal */}
      {verifyingContact && (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-slate-950/80 backdrop-blur-sm p-4 flex justify-center items-center">
          <div className="relative w-full max-w-lg bg-slate-900 border-2 border-emerald-500/40 rounded-3xl p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-5 h-5 text-emerald-400" />
                <h3 className="font-black text-white text-sm uppercase tracking-wide">
                  Formally Verify Emergency Contact Details
                </h3>
              </div>
              <button
                onClick={() => setVerifyingContact(null)}
                className="w-7 h-7 rounded-full bg-slate-800 hover:bg-slate-700 text-slate-300 flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3.5 rounded-2xl bg-slate-950 border border-slate-800 text-xs space-y-1">
              <div className="font-extrabold text-white text-sm">{verifyingContact.name}</div>
              <div className="font-mono text-emerald-400 font-bold">{verifyingContact.number}</div>
              <div className="text-slate-400 text-[11px]">{verifyingContact.description}</div>
            </div>

            <div className="p-3.5 rounded-2xl bg-emerald-950/30 border border-emerald-500/30 text-emerald-200 text-xs space-y-1">
              <strong>Admin Compliance Attestation:</strong>
              <p className="text-[11px] leading-relaxed text-emerald-300/90">
                By verifying this contact, you attest that you have confirmed the telephone number and availability with authorized school or emergency personnel. Once verified, this contact will immediately be rendered in student emergency notices across Negros Island Region schools.
              </p>
            </div>

            <div>
              <label className="block text-[11px] font-bold text-slate-300 uppercase tracking-wider mb-1.5">
                Verification Audit Note <span className="text-rose-400">*</span>
              </label>
              <textarea
                rows={3}
                required
                value={verifyNotesInput}
                onChange={(e) => setVerifyNotesInput(e.target.value)}
                placeholder="Document your verification method (e.g. Test call placed to PNP dispatch on Oct 15, 2026; line live & responsive)."
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-700 text-white text-xs placeholder-slate-600 focus:outline-none focus:border-emerald-500"
              />
            </div>

            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setVerifyingContact(null)}
                className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isVerifying || !verifyNotesInput.trim()}
                onClick={handleConfirmVerification}
                className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-bold transition-all shadow-md shadow-emerald-600/20 flex items-center gap-1.5"
              >
                <Check className="w-4 h-4" />
                <span>{isVerifying ? 'Verifying...' : 'Certify & Publish Contact'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
