require('dotenv').config();
const express = require('express');
const cors = require('cors');
const Stripe = require('stripe');

const app = express();
const PORT = process.env.PORT || 3000;

// Inizializza Stripe con la tua chiave segreta
const stripe = new Stripe(process.env.STRIPE_SECRET_KEY);

// Middleware
app.use(cors());
app.use(express.json());

// Test: se funziona, vedi questo messaggio
app.get('/', (req, res) => {
  res.json({
    message: 'SOTTOCASA API attiva',
    version: '1.0.0',
    timestamp: new Date().toISOString()
  });
});

// Health check (Render lo usa per capire se il server è vivo)
app.get('/health', (req, res) => {
  res.json({ status: 'ok' });
});

app.get('/api/health', (req, res) => {
  res.json({ status: 'ok' });
});
// ============================================
// CREAZIONE PAGAMENTO (quando il cliente compra)
// ============================================
app.post('/api/payments/create', async (req, res) => {
  try {
    const { amount, listingId, sellerAccountId } = req.body;
    
    // amount è in centesimi (50€ = 5000)
    const paymentIntent = await stripe.paymentIntents.create({
      amount: amount,
      currency: 'eur',
      automatic_payment_methods: {
        enabled: true,
      },
      metadata: {
        listingId: listingId,
        platform: 'sottocasa'
      },
      // Se hai un account connesso per il venditore:
      transfer_data: sellerAccountId ? {
        destination: sellerAccountId,
        amount: Math.round(amount * 0.90) // 90% al venditore
      } : undefined,
      application_fee_amount: sellerAccountId ? Math.round(amount * 0.10) : undefined // 10% a te
    });

    res.json({
      clientSecret: paymentIntent.client_secret,
      paymentIntentId: paymentIntent.id
    });
  } catch (error) {
    console.error('Errore creazione pagamento:', error);
    res.status(500).json({ error: error.message });
  }
});

// ============================================
// CATTURA PAGAMENTO (quando il venditore conferma consegna)
// ============================================
app.post('/api/payments/capture', async (req, res) => {
  try {
    const { paymentIntentId } = req.body;
    
    const paymentIntent = await stripe.paymentIntents.capture(paymentIntentId);
    
    res.json({
      status: paymentIntent.status,
      amount: paymentIntent.amount
    });
  } catch (error) {
    console.error('Errore cattura:', error);
    res.status(500).json({ error: error.message });
  }
});

// ============================================
// RIMBORSO (se il cliente contesta)
// ============================================
app.post('/api/payments/refund', async (req, res) => {
  try {
    const { paymentIntentId, amount } = req.body;
    
    const refund = await stripe.refunds.create({
      payment_intent: paymentIntentId,
      amount: amount // in centesimi, opzionale (se vuoto = rimborso totale)
    });
    
    res.json({
      refundId: refund.id,
      status: refund.status
    });
  } catch (error) {
    console.error('Errore rimborso:', error);
    res.status(500).json({ error: error.message });
  }
});

// ============================================
// WEBHOOK (Stripe ti avvisa quando succede qualcosa)
// ============================================
app.post('/webhook', express.raw({type: 'application/json'}), async (req, res) => {
  const sig = req.headers['stripe-signature'];
  
  let event;
  try {
    event = stripe.webhooks.constructEvent(
      req.body,
      sig,
      process.env.STRIPE_WEBHOOK_SECRET
    );
  } catch (err) {
    console.error('Webhook signature verification failed:', err.message);
    return res.status(400).send(`Webhook Error: ${err.message}`);
  }

  // Gestisci gli eventi
  switch (event.type) {
    case 'payment_intent.succeeded':
      console.log('Pagamento completato:', event.data.object.id);
      break;
    case 'payment_intent.payment_failed':
      console.log('Pagamento fallito:', event.data.object.id);
      break;
    case 'charge.refunded':
      console.log('Rimborso effettuato:', event.data.object.id);
      break;
    default:
      console.log('Evento non gestito:', event.type);
  }

  res.json({received: true});
});

// Avvia il server
app.listen(PORT, () => {
  console.log(`Server SOTTOCASA attivo su porta ${PORT}`);
});
