import {
  ActivityItem,
  Conversation,
  CustomerProfile,
  IntegrationSettings,
  KnowledgeEntry,
  NotificationItem,
  Order,
  Product,
  ProductPriceMatrix,
} from '../types/luster';

/**
 * Isolated mock repository.
 * Replace these functions with real API client calls when connecting a backend.
 */
export const MOCK_PRODUCTS: Product[] = [
  {
    id: 'prod-degreaser',
    sku: 'LUS-DEG-01',
    name: 'مزيل الدهون LUSTER',
    category: 'منظفات',
    description:
      'تركيبة مركزة فائقة القوة لإزالة الدهون والشحوم المستعصية عن أسطح المطابخ والشفاطات والأفران بأمان تام.',
    image: '/src/assets/images/luster_degreaser_bottle_1797118438027.jpg',
    sizes: ['1 لتر', '4 لتر', '20 لتر'],
    availability: 'available',
  },
  {
    id: 'prod-wood',
    sku: 'LUS-WOD-02',
    name: 'ملمع الخشب LUSTER',
    category: 'منظفات',
    description:
      'ملمع ومنظف للأثاث الخشبي والباركيه يمنح لمعاناً طبيعياً وحماية من الأتربة والرطوبة دون ترك أثر دهني.',
    image: '/src/assets/images/luster_wood_polish_bottle_1797118437806.jpg',
    sizes: ['1 لتر', '4 لتر'],
    availability: 'available',
  },
  {
    id: 'prod-freshener',
    sku: 'LUS-FRS-03',
    name: 'معطر LUSTER',
    category: 'معطرات',
    description:
      'معطر جو وأقمشة طويل المفعول بعبير اللافندر والزهور البيضاء، مناسب للاستخدام المنزلي والفندقي.',
    image: '/src/assets/images/luster_freshener_bottle_1797118437754.jpg',
    sizes: ['500 مل', '2 لتر', '4 لتر'],
    availability: 'available',
  },
  {
    id: 'prod-surface',
    sku: 'LUS-SRF-04',
    name: 'منظف الأسطح والزجاج LUSTER',
    category: 'أخرى',
    description:
      'بخاخ متعدد الاستخدامات للرخام والزجاج والأسطح الحساسة، خالٍ من المواد الكاشطة ويمنح جفافاً فورياً.',
    image: '/src/assets/images/luster_glass_spray_bottle_1797118438663.jpg',
    sizes: ['500 مل', '1 لتر', '4 لتر'],
    availability: 'low_stock',
  },
];

export const MOCK_PRICE_MATRICES: ProductPriceMatrix[] = [
  {
    productId: 'prod-degreaser',
    bySize: {
      '1 لتر': {
        EG: { retail: 115, wholesale: 92, bulk_wholesale: 78 },
        SA: { retail: 28, wholesale: 22, bulk_wholesale: 18 },
      },
      '4 لتر': {
        EG: { retail: 390, wholesale: 325, bulk_wholesale: 280 },
        SA: { retail: 85, wholesale: 68, bulk_wholesale: 56 },
      },
      '20 لتر': {
        EG: { retail: 1650, wholesale: 1380, bulk_wholesale: 1190 },
        SA: { retail: 340, wholesale: 285, bulk_wholesale: 240 },
      },
    },
  },
  {
    productId: 'prod-wood',
    bySize: {
      '1 لتر': {
        EG: { retail: 130, wholesale: 105, bulk_wholesale: 88 },
        SA: { retail: 32, wholesale: 25, bulk_wholesale: 21 },
      },
      '4 لتر': {
        EG: { retail: 440, wholesale: 365, bulk_wholesale: 315 },
        SA: { retail: 96, wholesale: 78, bulk_wholesale: 64 },
      },
    },
  },
  {
    productId: 'prod-freshener',
    bySize: {
      '500 مل': {
        EG: { retail: 85, wholesale: 68, bulk_wholesale: 55 },
        SA: { retail: 22, wholesale: 17, bulk_wholesale: 14 },
      },
      '2 لتر': {
        EG: { retail: 245, wholesale: 195, bulk_wholesale: 165 },
        SA: { retail: 58, wholesale: 46, bulk_wholesale: 38 },
      },
      '4 لتر': {
        EG: { retail: 420, wholesale: 350, bulk_wholesale: 295 },
        SA: { retail: 92, wholesale: 74, bulk_wholesale: 62 },
      },
    },
  },
  {
    productId: 'prod-surface',
    bySize: {
      '500 مل': {
        EG: { retail: 95, wholesale: 75, bulk_wholesale: 62 },
        SA: { retail: 24, wholesale: 19, bulk_wholesale: 15 },
      },
      '1 لتر': {
        EG: { retail: 155, wholesale: 125, bulk_wholesale: 105 },
        SA: { retail: 36, wholesale: 29, bulk_wholesale: 24 },
      },
      '4 لتر': {
        EG: { retail: 490, wholesale: 410, bulk_wholesale: 355 },
        SA: { retail: 108, wholesale: 88, bulk_wholesale: 74 },
      },
    },
  },
];

export const MOCK_CONVERSATIONS: Conversation[] = [
  {
    id: 'conv-1',
    customerId: 'cust-1',
    customerName: 'محمود أحمد',
    customerPhone: '+20 100 123 4567',
    avatarInitial: 'م',
    avatarColorClass: 'bg-[#EDE9FE] text-[#5B21B6]',
    market: 'EG',
    channel: 'whatsapp',
    isOnline: true,
    unreadCount: 2,
    controlMode: 'ai',
    lastMessagePreview: 'عايز أعرف سعر مزيل الدهون...',
    lastMessageTime: '09:32',
    messages: [
      {
        id: 'm-1',
        sender: 'customer',
        senderName: 'محمود أحمد',
        text: 'بكام مزيل الدهون؟ وهل متوفر حجم كبير؟',
        timestamp: '10:24',
      },
      {
        id: 'm-2',
        sender: 'ai',
        senderName: 'مساعد LUSTER الذكي',
        text: 'متاح مزيل الدهون بأحجام مختلفة:\n1 لتر، 4 لتر، 20 لتر.\nتحب أعرف الأسعار لكل حجم؟',
        timestamp: '10:25',
      },
      {
        id: 'm-3',
        sender: 'customer',
        senderName: 'محمود أحمد',
        text: 'نعم، من فضلك',
        timestamp: '10:25',
      },
    ],
  },
  {
    id: 'conv-2',
    customerId: 'cust-2',
    customerName: 'أحمد علي',
    customerPhone: '+20 112 884 9021',
    avatarInitial: 'أ',
    avatarColorClass: 'bg-[#FEF3C7] text-[#B45309]',
    market: 'EG',
    channel: 'facebook',
    isOnline: true,
    unreadCount: 3,
    controlMode: 'needs_human',
    lastMessagePreview: 'هل مناسب للأسطح الرخام؟',
    lastMessageTime: '09:20',
    messages: [
      {
        id: 'm-21',
        sender: 'customer',
        senderName: 'أحمد علي',
        text: 'السلام عليكم، عندي استفسار بخصوص منظف الدهون والأسطح.',
        timestamp: '09:16',
      },
      {
        id: 'm-22',
        sender: 'ai',
        senderName: 'مساعد LUSTER الذكي',
        text: 'أهلاً بك أستاذ أحمد! يسعدني مساعدتك، ما هو نوع السطح الذي ترغب بتنظيفه؟',
        timestamp: '09:17',
      },
      {
        id: 'm-23',
        sender: 'customer',
        senderName: 'أحمد علي',
        text: 'هل مناسب للأسطح الرخام؟ وهل يمكن إرسال خصم لطلبية فندق 40 عبوة؟',
        timestamp: '09:20',
      },
    ],
  },
  {
    id: 'conv-3',
    customerId: 'cust-3',
    customerName: 'سارة محمد',
    customerPhone: '+966 55 419 8832',
    avatarInitial: 'س',
    avatarColorClass: 'bg-[#E0E7FF] text-[#3730A3]',
    market: 'SA',
    channel: 'instagram',
    isOnline: false,
    unreadCount: 0,
    controlMode: 'human_active',
    assignedEmployee: 'مي',
    lastMessagePreview: 'ممكن أعدل الكمية؟',
    lastMessageTime: '08:47',
    messages: [
      {
        id: 'm-31',
        sender: 'customer',
        senderName: 'سارة محمد',
        text: 'مرحباً، أكدت طلب معطر LUSTER أمس لكن حابة أزود الكمية.',
        timestamp: '08:40',
      },
      {
        id: 'm-32',
        sender: 'human',
        senderName: 'مي (مدير النظام)',
        text: 'أهلاً أستاذة سارة، تم استلام المحادثة بنجاح. كم العبوات الجديدة المطلوبة؟',
        timestamp: '08:44',
      },
      {
        id: 'm-33',
        sender: 'customer',
        senderName: 'سارة محمد',
        text: 'ممكن أعدل الكمية؟ لتصبح 12 عبوة 2 لتر بدل 6.',
        timestamp: '08:47',
      },
    ],
  },
  {
    id: 'conv-4',
    customerId: 'cust-4',
    customerName: 'عمرو إبراهيم',
    customerPhone: '+966 50 932 1140',
    avatarInitial: 'ع',
    avatarColorClass: 'bg-[#DCFCE7] text-[#15803D]',
    market: 'SA',
    channel: 'whatsapp',
    isOnline: true,
    unreadCount: 4,
    controlMode: 'ai',
    lastMessagePreview: 'عايز أطلب كمية جملة للسعودية',
    lastMessageTime: '08:15',
    messages: [
      {
        id: 'm-41',
        sender: 'customer',
        senderName: 'عمرو إبراهيم',
        text: 'عايز أطلب كمية جملة للسعودية من ملمع الخشب ومزيل الدهون.',
        timestamp: '08:15',
      },
    ],
  },
  {
    id: 'conv-5',
    customerId: 'cust-5',
    customerName: 'خالد العتيبي',
    customerPhone: '+966 54 221 7760',
    avatarInitial: 'خ',
    avatarColorClass: 'bg-[#FCE7F3] text-[#9D174D]',
    market: 'SA',
    isOnline: false,
    unreadCount: 3,
    controlMode: 'needs_human',
    lastMessagePreview: 'أحتاج تسعيرة جملة الجملة لفرعين بالرياض',
    lastMessageTime: 'أمس',
    messages: [
      {
        id: 'm-51',
        sender: 'customer',
        senderName: 'خالد العتيبي',
        text: 'أحتاج تسعيرة جملة الجملة لفرعين بالرياض مع جدول التوريد الشهري.',
        timestamp: 'أمس 21:10',
      },
    ],
  },
];

export const MOCK_ORDERS: Order[] = [
  {
    id: '1024',
    status: 'pending_approval',
    customerId: 'cust-1',
    customerName: 'محمود أحمد',
    customerPhone: '+20 100 123 4567',
    market: 'EG',
    pricingTier: 'retail',
    customerConfirmedAt: '12 مايو 2025 - 10:30',
    createdAt: '12 مايو 2025 - 10:28',
    conversationId: 'conv-1',
    items: [
      {
        productId: 'prod-degreaser',
        productName: 'مزيل الدهون LUSTER',
        productImage: '/src/assets/images/luster_degreaser_bottle_1797118438027.jpg',
        size: '4 لتر',
        quantity: 5,
      },
    ],
  },
  {
    id: '1023',
    status: 'pending_approval',
    customerId: 'cust-4',
    customerName: 'عمرو إبراهيم',
    customerPhone: '+966 50 932 1140',
    market: 'SA',
    pricingTier: 'wholesale',
    customerConfirmedAt: '12 مايو 2025 - 09:45',
    createdAt: '12 مايو 2025 - 09:40',
    conversationId: 'conv-4',
    items: [
      {
        productId: 'prod-wood',
        productName: 'ملمع الخشب LUSTER',
        productImage: '/src/assets/images/luster_wood_polish_bottle_1797118437806.jpg',
        size: '4 لتر',
        quantity: 20,
      },
      {
        productId: 'prod-degreaser',
        productName: 'مزيل الدهون LUSTER',
        productImage: '/src/assets/images/luster_degreaser_bottle_1797118438027.jpg',
        size: '20 لتر',
        quantity: 6,
      },
    ],
  },
  {
    id: '1022',
    status: 'changes_requested',
    customerId: 'cust-3',
    customerName: 'سارة محمد',
    customerPhone: '+966 55 419 8832',
    market: 'SA',
    pricingTier: 'wholesale',
    customerConfirmedAt: '11 مايو 2025 - 18:15',
    createdAt: '11 مايو 2025 - 18:10',
    conversationId: 'conv-3',
    items: [
      {
        productId: 'prod-freshener',
        productName: 'معطر LUSTER',
        productImage: '/src/assets/images/luster_freshener_bottle_1797118437754.jpg',
        size: '2 لتر',
        quantity: 12,
      },
    ],
    changeRequestNote: 'يرجى تأكيد عنوان المستودع في جدة وتحديث الكمية إلى 12 عبوة.',
    ownerDecisionAt: '12 مايو 2025 - 08:50',
    ownerDecisionBy: 'مي',
  },
  {
    id: '1021',
    status: 'approved',
    customerId: 'cust-5',
    customerName: 'خالد العتيبي',
    customerPhone: '+966 54 221 7760',
    market: 'SA',
    pricingTier: 'bulk_wholesale',
    customerConfirmedAt: '11 مايو 2025 - 14:20',
    createdAt: '11 مايو 2025 - 14:00',
    conversationId: 'conv-5',
    items: [
      {
        productId: 'prod-degreaser',
        productName: 'مزيل الدهون LUSTER',
        productImage: '/src/assets/images/luster_degreaser_bottle_1797118438027.jpg',
        size: '20 لتر',
        quantity: 15,
      },
    ],
    ownerDecisionAt: '11 مايو 2025 - 15:05',
    ownerDecisionBy: 'مي',
  },
  {
    id: '1020',
    status: 'rejected',
    customerId: 'cust-2',
    customerName: 'أحمد علي',
    customerPhone: '+20 112 884 9021',
    market: 'EG',
    pricingTier: 'retail',
    customerConfirmedAt: '10 مايو 2025 - 16:00',
    createdAt: '10 مايو 2025 - 15:52',
    conversationId: 'conv-2',
    items: [
      {
        productId: 'prod-surface',
        productName: 'منظف الأسطح والزجاج LUSTER',
        productImage: '/src/assets/images/luster_glass_spray_bottle_1797118438663.jpg',
        size: '500 مل',
        quantity: 2,
      },
    ],
    rejectionReason: 'العميل طلب إلغاء الطلب وتغيير الصنف قبل الشحن.',
    ownerDecisionAt: '10 مايو 2025 - 17:12',
    ownerDecisionBy: 'مي',
  },
];

export const MOCK_NOTIFICATIONS: NotificationItem[] = [
  {
    id: 'notif-1',
    title: 'طلبات بانتظار موافقتك',
    description: 'تأكيد العميل لا يعتمد الطلب — يرجى مراجعة طلب #1024 والطلبات المعلقة.',
    time: 'منذ 5 دقائق',
    read: false,
    severity: 'warning',
    targetRoute: { screen: 'order_detail', orderId: '1024' },
  },
  {
    id: 'notif-2',
    title: 'محادثة تحتاج تدخل بشري',
    description: 'أحمد علي يسأل عن استخدام مزيل الدهون على الرخام وخصم الفنادق.',
    time: 'منذ 12 دقيقة',
    read: false,
    severity: 'warning',
    targetRoute: { screen: 'conversation_detail', conversationId: 'conv-2' },
  },
  {
    id: 'notif-3',
    title: 'طلب جملة جديد من السعودية',
    description: 'عمرو إبراهيم أرسل طلبية جملة #1023 بانتظار الاعتماد.',
    time: 'منذ 35 دقيقة',
    read: true,
    severity: 'info',
    targetRoute: { screen: 'order_detail', orderId: '1023' },
  },
];

export const MOCK_ACTIVITIES: ActivityItem[] = [
  {
    id: 'act-1',
    title: 'تأكيد العميل للطلب #1024 (بانتظار موافقة الإدارة)',
    actor: 'محمود أحمد · مصر',
    time: '10:30 ص',
    type: 'order',
  },
  {
    id: 'act-2',
    title: 'استلام محادثة سارة محمد وإيقاف الرد الآلي',
    actor: 'مي · مدير النظام',
    time: '08:44 ص',
    type: 'conversation',
  },
  {
    id: 'act-3',
    title: 'اعتماد طلب جملة الجملة #1021',
    actor: 'مي · مدير النظام',
    time: 'أمس',
    type: 'order',
  },
];

export const MOCK_KNOWLEDGE_BASE: KnowledgeEntry[] = [
  {
    id: 'kb-1',
    title: 'دليل استخدام مزيل الدهون على الأسطح الحساسة',
    category: 'إرشادات السلامة',
    summary: 'يُمنع استخدام مزيل الدهون المركز على الرخام الطبيعي غير المعالج؛ يُنصح باستخدام منظف الأسطح LUSTER.',
    updatedAt: 'منذ يومين',
    active: true,
  },
  {
    id: 'kb-2',
    title: 'شروط البيع بالجملة وجملة الجملة (مصر والسعودية)',
    category: 'سياسات التسعير',
    summary: 'الحد الأدنى لأسعار الجملة 10 عبوات ولجملة الجملة 50 عبوة مع اشتراط موافقة الإدارة قبل التوريد.',
    updatedAt: 'منذ 4 أيام',
    active: true,
  },
  {
    id: 'kb-3',
    title: 'مواعيد الشحن والتوصيل بين المحافظات والمناطق',
    category: 'اللوجستيات',
    summary: 'القاهرة والجيزة خلال 24 ساعة، الرياض وجدة خلال 48 ساعة عمل بعد اعتماد الطلب.',
    updatedAt: 'منذ أسبوع',
    active: true,
  },
];

export const MOCK_CUSTOMERS: CustomerProfile[] = [
  {
    id: 'cust-1',
    name: 'محمود أحمد',
    phone: '+20 100 123 4567',
    market: 'EG',
    segment: 'retail',
    totalOrders: 4,
    lastActive: 'اليوم 10:25',
  },
  {
    id: 'cust-2',
    name: 'أحمد علي',
    phone: '+20 112 884 9021',
    market: 'EG',
    segment: 'wholesale',
    totalOrders: 2,
    lastActive: 'اليوم 09:20',
  },
  {
    id: 'cust-3',
    name: 'سارة محمد',
    phone: '+966 55 419 8832',
    market: 'SA',
    segment: 'wholesale',
    totalOrders: 6,
    lastActive: 'اليوم 08:47',
  },
  {
    id: 'cust-4',
    name: 'عمرو إبراهيم',
    phone: '+966 50 932 1140',
    market: 'SA',
    segment: 'wholesale',
    totalOrders: 3,
    lastActive: 'اليوم 08:15',
  },
  {
    id: 'cust-5',
    name: 'خالد العتيبي',
    phone: '+966 54 221 7760',
    market: 'SA',
    segment: 'bulk_wholesale',
    totalOrders: 11,
    lastActive: 'أمس',
  },
];

export const MOCK_SETTINGS: IntegrationSettings = {
  whatsappConnected: true,
  aiAutoReplyEnabled: true,
  requireOwnerApproval: true,
  escalationKeywords: ['خصم خاص', 'جملة الجملة', 'تعديل الطلب', 'رخام'],
};
