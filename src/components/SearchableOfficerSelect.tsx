import React, { useState, useRef, useEffect, useMemo } from 'react';
import { Search, ChevronDown, Check, X, Shield, Users, User } from 'lucide-react';
import { AdminUser, UserRole } from '../types/safeline';

interface SearchableOfficerSelectProps {
  value: string;
  onChange: (value: string) => void;
  options: AdminUser[];
  placeholder?: string;
  roleType: 'safety_officer' | 'mental_health_professional' | 'guidance_counselor';
  disabled?: boolean;
}

export const SearchableOfficerSelect: React.FC<SearchableOfficerSelectProps> = ({
  value,
  onChange,
  options,
  placeholder = 'Select personnel...',
  roleType,
  disabled = false,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const containerRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  const isSafety = roleType === 'safety_officer';
  const themeBorder = isSafety ? 'focus:border-blue-400' : 'focus:border-emerald-400';
  const activeRing = isSafety ? 'border-blue-500 ring-2 ring-blue-500/20' : 'border-emerald-500 ring-2 ring-emerald-500/20';
  const badgeColor = isSafety ? 'bg-blue-500/20 text-blue-300 border-blue-500/30' : 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30';
  const hoverBg = isSafety ? 'hover:bg-blue-500/10' : 'hover:bg-emerald-500/10';
  const selectedBg = isSafety ? 'bg-blue-600/20 text-blue-200 border-blue-500/40' : 'bg-emerald-600/20 text-emerald-200 border-emerald-500/40';

  // Find currently selected user
  const selectedUser = useMemo(() => {
    return options.find(
      (o) => o.fullName === value || o.username === value || o.email === value
    );
  }, [options, value]);

  // Filter options based on search query
  const filteredOptions = useMemo(() => {
    const query = searchTerm.toLowerCase().trim();
    if (!query) return options;
    return options.filter((o) => {
      const name = (o.fullName || '').toLowerCase();
      const dept = (o.department || '').toLowerCase();
      const username = (o.username || '').toLowerCase();
      const email = (o.email || '').toLowerCase();
      return (
        name.includes(query) ||
        dept.includes(query) ||
        username.includes(query) ||
        email.includes(query)
      );
    });
  }, [options, searchTerm]);

  // Close dropdown on click outside
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
        setSearchTerm('');
      }
    };

    if (isOpen) {
      document.addEventListener('mousedown', handleClickOutside);
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [isOpen]);

  // Focus search input on open
  useEffect(() => {
    if (isOpen && searchInputRef.current) {
      setTimeout(() => {
        searchInputRef.current?.focus();
      }, 50);
    }
  }, [isOpen]);

  // Keyboard navigation
  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      setIsOpen(false);
      setSearchTerm('');
    }
  };

  const handleSelect = (user: AdminUser) => {
    onChange(user.fullName);
    setIsOpen(false);
    setSearchTerm('');
  };

  return (
    <div className="relative w-full mb-1" ref={containerRef} onKeyDown={handleKeyDown}>
      {/* Dropdown Trigger Button */}
      <button
        type="button"
        disabled={disabled}
        onClick={() => setIsOpen(!isOpen)}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        className={`w-full px-3 py-2.5 rounded-xl bg-slate-950 border border-slate-700 text-left text-xs font-semibold flex items-center justify-between gap-2 transition-all shadow-inner ${
          isOpen ? activeRing : 'hover:border-slate-600'
        } ${disabled ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'}`}
      >
        <div className="flex items-center gap-2 min-w-0 flex-1">
          {isSafety ? (
            <div className="w-6 h-6 rounded-lg bg-blue-500/20 border border-blue-500/30 flex items-center justify-center shrink-0 text-blue-400">
              <Shield className="w-3.5 h-3.5" />
            </div>
          ) : (
            <div className="w-6 h-6 rounded-lg bg-emerald-500/20 border border-emerald-500/30 flex items-center justify-center shrink-0 text-emerald-400">
              <Users className="w-3.5 h-3.5" />
            </div>
          )}
          
          {selectedUser ? (
            <div className="min-w-0 flex-1 truncate">
              <span className="text-white font-bold block truncate">
                {selectedUser.fullName}
              </span>
              <span className="text-[10px] text-slate-400 block truncate">
                {selectedUser.department || selectedUser.email || (isSafety ? 'Safety Officer' : 'Mental Wellness Professional')}
              </span>
            </div>
          ) : value ? (
            <div className="min-w-0 flex-1 truncate">
              <span className="text-white font-bold block truncate">{value}</span>
              <span className="text-[10px] text-slate-400 block">Registered Staff</span>
            </div>
          ) : (
            <span className="text-slate-400 font-normal">{placeholder}</span>
          )}
        </div>

        <ChevronDown
          className={`w-4 h-4 text-slate-400 transition-transform shrink-0 ${
            isOpen ? 'rotate-180 text-amber-400' : ''
          }`}
        />
      </button>

      {/* Searchable Dropdown Popover */}
      {isOpen && (
        <div className="absolute left-0 right-0 top-full mt-1.5 z-50 rounded-2xl bg-slate-900 border border-slate-700 shadow-2xl shadow-slate-950/80 overflow-hidden animate-in fade-in-0 zoom-in-95 duration-100">
          {/* Search Input Box */}
          <div className="p-2 border-b border-slate-800 bg-slate-950/90 flex items-center gap-2">
            <Search className="w-3.5 h-3.5 text-slate-400 ml-1 shrink-0" />
            <input
              ref={searchInputRef}
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder={`Search ${isSafety ? 'safety officer' : 'mental wellness professional'} by name or dept...`}
              className="w-full bg-transparent text-white text-xs placeholder-slate-500 focus:outline-none py-1"
            />
            {searchTerm && (
              <button
                type="button"
                onClick={() => setSearchTerm('')}
                className="p-1 rounded-md hover:bg-slate-800 text-slate-400 hover:text-white"
                title="Clear search"
              >
                <X className="w-3 h-3" />
              </button>
            )}
          </div>

          {/* Options Counter Header */}
          <div className="px-3 py-1.5 bg-slate-950/50 border-b border-slate-800/80 flex items-center justify-between text-[10px] text-slate-400 font-medium">
            <span>
              {filteredOptions.length} registered {isSafety ? 'officer(s)' : 'mental wellness professional(s)'}
            </span>
            {searchTerm && <span>Filtering: "{searchTerm}"</span>}
          </div>

          {/* Options List */}
          <div className="max-h-56 overflow-y-auto divide-y divide-slate-800/60 p-1">
            {filteredOptions.length === 0 ? (
              <div className="p-4 text-center">
                <User className="w-6 h-6 text-slate-600 mx-auto mb-1" />
                <p className="text-xs text-slate-400 font-medium">
                  No {isSafety ? 'safety officers' : 'mental wellness professionals'} found
                </p>
                <p className="text-[10px] text-slate-500 mt-0.5">
                  Try searching with a different name or department
                </p>
              </div>
            ) : (
              filteredOptions.map((user) => {
                const isSelected =
                  user.fullName === value ||
                  user.username === value ||
                  user.email === value;

                return (
                  <button
                    key={user.id}
                    type="button"
                    onClick={() => handleSelect(user)}
                    className={`w-full text-left px-3 py-2 rounded-xl text-xs flex items-center justify-between gap-2.5 transition-colors ${
                      isSelected
                        ? selectedBg
                        : `${hoverBg} text-slate-200 hover:text-white`
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0 flex-1">
                      <div
                        className={`w-7 h-7 rounded-lg flex items-center justify-center text-[11px] font-bold shrink-0 border ${
                          isSelected
                            ? isSafety
                              ? 'bg-blue-600 text-white border-blue-400'
                              : 'bg-emerald-600 text-white border-emerald-400'
                            : 'bg-slate-800 text-slate-300 border-slate-700'
                        }`}
                      >
                        {user.fullName
                          .split(' ')
                          .map((n) => n[0])
                          .slice(0, 2)
                          .join('')
                          .toUpperCase()}
                      </div>
                      <div className="min-w-0 flex-1 truncate">
                        <div className="flex items-center gap-1.5 truncate">
                          <span className="font-semibold text-white truncate">
                            {user.fullName}
                          </span>
                          {user.username && (
                            <span className="text-[10px] text-slate-500 font-mono">
                              @{user.username}
                            </span>
                          )}
                        </div>
                        <span className="text-[10px] text-slate-400 block truncate">
                          {user.department || user.email || 'Personnel'}
                        </span>
                      </div>
                    </div>

                    {isSelected && (
                      <Check
                        className={`w-4 h-4 shrink-0 ${
                          isSafety ? 'text-blue-400' : 'text-emerald-400'
                        }`}
                      />
                    )}
                  </button>
                );
              })
            )}

            {searchTerm.trim() && (
              <button
                type="button"
                onClick={() => {
                  onChange(searchTerm.trim());
                  setIsOpen(false);
                  setSearchTerm('');
                }}
                className="w-full p-2.5 text-left flex items-center justify-between border-t border-slate-800 bg-slate-950/60 hover:bg-slate-800/80 text-xs text-amber-300 font-semibold transition-colors cursor-pointer"
              >
                <div className="flex items-center gap-2">
                  <User className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                  <span>Use custom name: "{searchTerm.trim()}"</span>
                </div>
                <span className="text-[10px] text-slate-500 font-normal">Custom Input</span>
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
