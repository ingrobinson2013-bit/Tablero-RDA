import { NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

const ACCOUNT_STATUS_LABELS = {
  1: 'ACTIVA',
  2: 'DESHABILITADA',
  3: 'PAGO PENDIENTE',
  7: 'EN REVISIÓN',
  9: 'PERÍODO DE GRACIA',
  100: 'PENDIENTE DE CIERRE',
  101: 'CERRADA',
};

export async function GET(request) {
  const { searchParams } = new URL(request.url);
  const datePreset = searchParams.get('date_preset') || 'maximum'; // today, yesterday, last_7d, last_30d

  const token = process.env.META_ACCESS_TOKEN?.trim();
  const adAccountId = process.env.META_AD_ACCOUNT_ID?.trim();

  if (!token || !adAccountId) {
    return NextResponse.json(
      {
        error: 'Credenciales de Meta no configuradas',
        configured: false,
        account: null,
        data: {
          spend: 0,
          cpa: 0,
          cac: 0,
          roas: 0,
          purchases: 0,
          leads: 0,
          daily: [],
        },
      },
      { status: 200 }
    );
  }

  const cleanAccountId = adAccountId.replace(/^act_/i, '');

  try {
    const urlAccount = `https://graph.facebook.com/v21.0/act_${cleanAccountId}?fields=id,name,account_status,currency&access_token=${token}`;
    const urlTotal = `https://graph.facebook.com/v21.0/act_${cleanAccountId}/insights?fields=spend,action_values,actions,cost_per_action_type,purchase_roas&date_preset=${datePreset}&access_token=${token}`;
    const urlDaily = `https://graph.facebook.com/v21.0/act_${cleanAccountId}/insights?fields=spend,actions,action_values&time_increment=1&date_preset=${datePreset}&limit=1000&access_token=${token}`;

    const [resAccount, resTotal, resDaily] = await Promise.all([
      fetch(urlAccount, { cache: 'no-store' }),
      fetch(urlTotal, { cache: 'no-store' }),
      fetch(urlDaily, { cache: 'no-store' }),
    ]);

    const [dataAccount, dataTotal, dataDaily] = await Promise.all([
      resAccount.json(),
      resTotal.json(),
      resDaily.json(),
    ]);

    if (dataAccount.error) {
      throw new Error(dataAccount.error.message);
    }
    if (dataTotal.error) {
      throw new Error(dataTotal.error.message);
    }
    if (dataDaily.error) {
      throw new Error(dataDaily.error.message);
    }

    const statusCode = Number(dataAccount.account_status || 0);
    const account = {
      id: dataAccount.id || `act_${cleanAccountId}`,
      name: dataAccount.name || `act_${cleanAccountId}`,
      status: statusCode,
      statusLabel: ACCOUNT_STATUS_LABELS[statusCode] || `ESTADO ${statusCode}`,
      currency: dataAccount.currency || 'COP',
    };

    const summary = dataTotal.data?.[0] || {};
    const spend = parseFloat(summary.spend) || 0;

    const roasAction = summary.purchase_roas?.find((a) => a.action_type === 'omni_purchase');
    const roas = roasAction ? parseFloat(roasAction.value) : 0;

    const purchasesAction = summary.actions?.find(
      (a) => a.action_type === 'omni_purchase' || a.action_type === 'purchase'
    );
    const leadsAction = summary.actions?.find((a) => a.action_type === 'lead');

    const purchases = purchasesAction ? parseInt(purchasesAction.value, 10) : 0;
    const leads = leadsAction ? parseInt(leadsAction.value, 10) : 0;

    const cac = purchases > 0 ? spend / purchases : 0;
    const cpa = leads > 0 ? spend / leads : purchases > 0 ? spend / purchases : 0;

    const daily = (dataDaily.data || []).map((day) => {
      const dSpend = parseFloat(day.spend) || 0;
      const dPurchases =
        parseInt(
          day.actions?.find((a) => a.action_type === 'omni_purchase' || a.action_type === 'purchase')?.value || 0,
          10
        ) || 0;
      const dLeads = parseInt(day.actions?.find((a) => a.action_type === 'lead')?.value || 0, 10) || 0;

      const dCac = dPurchases > 0 ? dSpend / dPurchases : 0;
      const dCpa = dLeads > 0 ? dSpend / dLeads : dPurchases > 0 ? dSpend / dPurchases : 0;

      return {
        date: day.date_start,
        spend: dSpend,
        purchases: dPurchases,
        leads: dLeads,
        cac: dCac,
        cpa: dCpa,
      };
    });

    return NextResponse.json(
      {
        configured: true,
        account,
        data: {
          spend,
          cpa,
          cac,
          roas,
          purchases,
          leads,
          daily,
        },
      },
      {
        headers: {
          'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0',
        },
      }
    );
  } catch (error) {
    console.error('[META API ERROR]:', error.message);
    return NextResponse.json({ error: error.message, configured: true, account: null }, { status: 500 });
  }
}
