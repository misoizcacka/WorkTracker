import React, { createContext, useState, useCallback, useMemo, useEffect, useContext } from 'react';
import { supabase } from '../utils/supabase';
import { Invite } from '../types';
import { buildInviteLink } from '../utils/invites';
import { EmployeesContext } from './EmployeesContext';

interface InvitesContextType {
  invites: Invite[];
  createInvite: (inviteData: { full_name?: string; email?: string; role?: 'worker' | 'manager'; employee_id?: string }) => Promise<{ invite: Invite; inviteLink: string } | undefined>;
  refreshInvites: () => Promise<void>;
  getInviteByToken: (token: string) => Promise<Invite | undefined>;
  getInviteByCode: (code: string) => Promise<Invite | undefined>;
  getInviteLink: (invite: Pick<Invite, 'token'>) => string;
  updateInviteStatus: (token: string, status: 'pending' | 'accepted' | 'expired') => Promise<void>;
  updateInvite: (updatedInvite: Invite) => Promise<Invite>; // NEW: Function to update an invite
  deleteInvite: (inviteId: string) => Promise<void>;
}

export const InvitesContext = createContext<InvitesContextType | null>(null);

export function InvitesProvider({ children }: { children: React.ReactNode }) {
  const [invites, setInvites] = useState<Invite[]>([]);
  const [userCompanyId, setUserCompanyId] = useState<string | null>(null); // New state for company ID
  const employeesContext = useContext(EmployeesContext);

  const refreshInvites = useCallback(async () => {
    if (!userCompanyId) return;

    const { data, error } = await supabase
      .from('invites')
      .select('*')
      .eq('status', 'pending')
      .eq('company_id', userCompanyId);

    if (error) {
      console.error('Error fetching invites:', error);
      throw error;
    }

    setInvites((data || []) as Invite[]);
  }, [userCompanyId]);

  useEffect(() => {
    const getCompanyId = async () => {
      const { data: { session }, error } = await supabase.auth.getSession();

      // If no session or no user, then no company_id can be determined yet.
      // This is expected on pages like signup or login.
      if (!session || !session.user || !session.user.id) {
        setUserCompanyId(null); // Explicitly set to null if no user
        // We don't have a 'loading' state in InvitesProvider, so no setLoading(false) here.
        return;
      }

      // app_metadata can only be changed by the server, user_metadata is the fallback for older accounts
      const claimedCompanyId = session?.user?.app_metadata?.company_id ?? session?.user?.user_metadata?.company_id;
      if (claimedCompanyId) {
        setUserCompanyId(claimedCompanyId);
      } else {
        // If company_id is not in session, try fetching from employee table
        const { data: employeeData, error: employeeError } = await supabase
          .from('employees')
          .select('company_id')
          .eq('id', session.user.id) // Use session.user.id directly
          .maybeSingle();
        
        if (employeeData?.company_id) {
            setUserCompanyId(employeeData.company_id);
        } else if (employeeError) {
            console.error('Error fetching company_id from employee table:', employeeError);
        }
      }
    };

    getCompanyId();
  }, []); // Run once on mount to get company ID


  useEffect(() => {
    if (!userCompanyId) return; // Don't fetch invites until company ID is available

    refreshInvites().catch(error => {
      console.error('Error refreshing invites:', error);
    });

    // Setup real-time subscription for the specific company
    const inviteSubscription = supabase
      .channel(`invites_changes_company_${userCompanyId}`) // Unique channel per company
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'invites', filter: `company_id=eq.${userCompanyId}` }, // Filter by company ID
        payload => {
          console.log('Invite Change received!', payload);
          setInvites(prevInvites => {
            const newInvite = payload.new as Invite;
            const oldInvite = payload.old as Invite;

            if (payload.eventType === 'INSERT') {
              if (newInvite.status === 'pending') {
                return [...prevInvites, newInvite];
              }
            } else if (payload.eventType === 'UPDATE') {
              if (newInvite.status !== 'pending') {
                return prevInvites.filter(inv => inv.id !== oldInvite.id);
              } else {
                return prevInvites.map(inv =>
                  inv.id === oldInvite.id ? newInvite : inv
                );
              }
            } else if (payload.eventType === 'DELETE') {
              return prevInvites.filter(inv => inv.id !== oldInvite.id);
            }
            return prevInvites;
          });
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(inviteSubscription);
    };
  }, [userCompanyId, refreshInvites]); // Re-run effect when company ID changes

  const createInvite = useCallback(async (inviteData: { full_name?: string; email?: string; role?: 'worker' | 'manager'; employee_id?: string }): Promise<{ invite: Invite; inviteLink: string } | undefined> => {
    if (!userCompanyId) {
      console.error('Company ID not available for creating invite.');
      throw new Error('Company ID not available.');
    }

    const { data, error: functionError } = await supabase.functions.invoke('create-worker-invite', {
      body: {
        full_name: inviteData.full_name,
        email: inviteData.email,
        role: inviteData.role,
        employee_id: inviteData.employee_id,
        company_id: userCompanyId,
      }
    });

    if (functionError) {
      console.error('Error invoking create-worker-invite function:', functionError);
      throw functionError;
    }

    const newInvite = (data as any).invite as Invite;
    const inviteLink = (data as any).inviteLink as string;

    if (newInvite && inviteLink) {
      setInvites(prevInvites => (
        prevInvites.some(invite => invite.id === newInvite.id)
          ? prevInvites
          : [...prevInvites, newInvite]
      ));
      
      // Manually refresh pending invites count in EmployeesContext
      if (inviteData.role === 'worker') {
        console.log('🔄 Triggering pending invites refresh after create...');
        employeesContext?.refreshPendingInvites?.();
      }
      
      return { invite: newInvite, inviteLink };
    }
    return undefined;
  }, [userCompanyId, employeesContext]);

  const updateInvite = useCallback(async (updatedInvite: Invite): Promise<Invite> => { // NEW: updateInvite function
    if (!userCompanyId) throw new Error("Company ID not available.");

    const { data, error } = await supabase
      .from('invites')
      .update({ 
        full_name: updatedInvite.full_name,
        email: '',
        role: updatedInvite.role,
      })
      .eq('id', updatedInvite.id)
      .eq('company_id', userCompanyId) // Ensure update is scoped to company
      .select()
      .single();

    if (error) {
      console.error('Error updating invite:', error);
      throw error;
    }

    setInvites(prevInvites => prevInvites.map(inv => inv.id === updatedInvite.id ? data : inv));
    return data;
  }, [userCompanyId]);

  const getInviteByToken = useCallback(async (token: string): Promise<Invite | undefined> => {
    const { data, error } = await supabase
      .rpc('get_invite_details', { invite_token: token })
      .single();

    if (error) {
      console.error('Error fetching invite by token:', error);
      return undefined;
    }

    return data as Invite;
  }, []);

  const getInviteByCode = useCallback(async (code: string): Promise<Invite | undefined> => {
    const { data, error } = await supabase
      .rpc('get_active_invite_by_code', { invite_code_in: code })
      .single();

    if (error) {
      console.error('Error fetching invite by code:', error);
      return undefined;
    }

    return data as Invite;
  }, []);

  const getInviteLink = useCallback((invite: Pick<Invite, 'token'>) => buildInviteLink(invite.token), []);

  const updateInviteStatus = useCallback(async (token: string, status: 'pending' | 'accepted' | 'expired') => {
    if (!userCompanyId) throw new Error("Company ID not available.");
    const { error } = await supabase
      .from('invites')
      .update({ status })
      .eq('token', token)
      .eq('company_id', userCompanyId); // Ensure update is scoped to company

    if (error) {
      console.error('Error updating invite status:', error);
    }
  }, [userCompanyId]);

  const deleteInvite = useCallback(async (inviteId: string) => {
    if (!userCompanyId) throw new Error("Company ID not available.");
    
    // Find the invite to check if it's a worker invite
    const inviteToDelete = invites.find(inv => inv.id === inviteId);
    console.log('🗑️ Deleting invite:', inviteId, 'Role:', inviteToDelete?.role);
    
    const { error } = await supabase
      .from('invites')
      .delete()
      .eq('id', inviteId)
      .eq('company_id', userCompanyId); // Ensure delete is scoped to company

    if (error) {
      console.error('Error deleting invite:', error);
      throw error;
    }

    setInvites(prevInvites => prevInvites.filter(invite => invite.id !== inviteId));
    
    // Manually refresh pending invites count if it was a worker invite
    if (inviteToDelete?.role === 'worker') {
      console.log('🔄 Triggering pending invites refresh after delete...');
      employeesContext?.refreshPendingInvites?.();
    } else {
      console.log('⏭️ Skipping refresh - not a worker invite');
    }
  }, [userCompanyId, invites, employeesContext]);

  const value = useMemo(() => ({
    invites,
    createInvite,
    refreshInvites,
    getInviteByToken,
    getInviteByCode,
    getInviteLink,
    updateInviteStatus,
    updateInvite, // NEW: Add updateInvite to the context value
    deleteInvite,
  }), [invites, createInvite, refreshInvites, getInviteByToken, getInviteByCode, getInviteLink, updateInviteStatus, updateInvite, deleteInvite]);

  return (
    <InvitesContext.Provider value={value}>
      {children}
    </InvitesContext.Provider>
  );
}
