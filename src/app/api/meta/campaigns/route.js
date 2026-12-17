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
  const datePreset = searchParams.get('date_preset') || 'maximum';
  const since = searchParams.get('since');
  const until = searchParams.get('until');

  let dateQuery = `date_preset=${datePreset}`;
  if (since && until) {
    dateQuery = `time_range={"since":"${since}","until":"${until}"}`;
  }

  const token = process.env.META_ACCESS_TOKEN?.trim();
  const adAccountId = process.env.META_AD_ACCOUNT_ID?.trim();

  if (!token || !adAccountId) {
    return NextResponse.json(
      {
        error: 'Meta credentials not configured',
        configured: false,
        account: null,
        campaigns: [],
      },
      { status: 200 }
    );
  }

  const cleanAccountId = adAccountId.replace(/^act_/i, '');

  try {
    const urlAccount = `https://graph.facebook.com/v21.0/act_${cleanAccountId}?fields=id,name,account_status,currency&access_token=${token}`;
    const urlCampaigns = `https://graph.facebook.com/v21.0/act_${cleanAccountId}/campaigns?fields=name,status,effective_status,objective&limit=100&access_token=${token}`;
    const urlInsights = `https://graph.facebook.com/v21.0/act_${cleanAccountId}/insights?level=campaign&fields=campaign_id,campaign_name,spend,actions,action_values,impressions,inline_link_clicks,reach&${dateQuery}&limit=100&access_token=${token}`;

    const [resAccount, resCampaigns, resInsights] = await Promise.all([
      fetch(urlAccount, { cache: 'no-store' }),
      fetch(urlCampaigns, { cache: 'no-store' }),
      fetch(urlInsights, { cache: 'no-store' }),
    ]);

    const [dataAccount, dataCampaigns, dataInsights] = await Promise.all([
      resAccount.json(),
      resCampaigns.json(),
      resInsights.json(),
    ]);

    if (dataAccount.error) {
      throw new Error(dataAccount.error.message);
    }
    if (dataCampaigns.error) {
      throw new Error(dataCampaigns.error.message);
    }
    if (dataInsights.error) {
      throw new Error(dataInsights.error.message);
    }

    const statusCode = Number(dataAccount.account_status || 0);
    const account = {
      id: dataAccount.id || `act_${cleanAccountId}`,
      name: dataAccount.name || `act_${cleanAccountId}`,
      status: statusCode,
      statusLabel: ACCOUNT_STATUS_LABELS[statusCode] || `ESTADO ${statusCode}`,
      currency: dataAccount.currency || 'COP',
    };

    const campaignsList = dataCampaigns.data || [];
    const insightsList = dataInsights.data || [];

    const insightsMap = new Map();
    insightsList.forEach((insight) => {
      insightsMap.set(insight.campaign_id, insight);
    });

    const mergedCampaigns = campaignsList.map((camp) => {
      const insight = insightsMap.get(camp.id) || {};

      const spend = parseFloat(insight.spend) || 0;
      const impressions = parseInt(insight.impressions, 10) || 0;
      const reach = parseInt(insight.reach, 10) || 0;
      const clicks = parseInt(insight.inline_link_clicks, 10) || 0;

      const purchaseActions = insight.actions?.find(
        (a) => a.action_type === 'omni_purchase' || a.action_type === 'purchase'
      );
      const leadActions = insight.actions?.find((a) => a.action_type === 'lead');

      const convActions =
        insight.actions?.filter(
          (a) =>
            a.action_type.includes('messaging_first_reply') ||
            a.action_type.includes('messaging_conversation_started') ||
            a.action_type.includes('messenger_conversation_started')
        ) || [];

      const purchases = purchaseActions ? parseInt(purchaseActions.value, 10) : 0;
      const leads = leadActions ? parseInt(leadActions.value, 10) : 0;
      const conversations = convActions.reduce((sum, a) => sum + (parseInt(a.value, 10) || 0), 0);

      const primaryConversions = conversations > 0 ? conversations : purchases > 0 ? purchases : leads;

      const purchaseValObj = insight.action_values?.find(
        (v) => v.action_type === 'omni_purchase' || v.action_type === 'purchase'
      );
      const purchaseValue = purchaseValObj ? parseFloat(purchaseValObj.value) : 0;
      const roas = spend > 0 ? purchaseValue / spend : 0;

      const cpc = clicks > 0 ? spend / clicks : 0;
      const ctr = impressions > 0 ? (clicks / impressions) * 100 : 0;
      const cpa = primaryConversions > 0 ? spend / primaryConversions : 0;

      return {
        id: camp.id,
        name: camp.name,
        status: camp.status,
        effective_status: camp.effective_status,
        objective: camp.objective,
        spend,
        impressions,
        reach,
        clicks,
        purchases,
        leads,
        conversations,
        primaryConversions,
        purchaseValue,
        roas,
        cpc,
        ctr,
        cpa,
      };
    });

    const filteredCampaigns = mergedCampaigns.filter((c) => c.effective_status === 'ACTIVE' || c.spend > 0);
    filteredCampaigns.sort((a, b) => b.spend - a.spend);

    return NextResponse.json(
      {
        configured: true,
        account,
        campaigns: filteredCampaigns,
      },
      {
        headers: {
          'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0',
        },
      }
    );
  } catch (error) {
    console.error('[META CAMPAIGNS API ERROR]:', error.message);
    return NextResponse.json({ error: error.message, configured: true, account: null, campaigns: [] }, { status: 500 });
  }
}
