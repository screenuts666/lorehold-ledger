import { Component, computed, inject, input, output, signal, effect, OnDestroy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { IonIcon } from '@ionic/angular/standalone';
import { addIcons } from 'ionicons';
import {
  sparklesOutline,
  flameOutline,
  cardOutline,
  cubeOutline,
  pricetagOutline,
  openOutline,
  trashOutline,
  trendingUpOutline,
  trendingDownOutline,
  shieldCheckmarkOutline,
  warningOutline,
  searchOutline,
  refresh,
  eyeOutline,
  eyeOffOutline
} from 'ionicons/icons';
import { Chart, ChartDataset } from 'chart.js/auto';

import { MtgProduct } from '../../../models/product.model';
import { ViewModeType } from '../../../models/filter.model';
import { LanguageService } from '../../services/language.service';
import { EmptyStateComponent } from '../../../shared/components/empty-state/empty-state.component';
import { CHART_THEME, createThemeGradient } from '../../../utils/chart-theme.utils';

export type SecretLairChip = 'all' | 'commander' | 'bundles' | 'artist' | 'universes' | 'lands' | 'bargains';
export type SecretLairFoilFilter = 'all' | 'foil' | 'nonfoil';

@Component({
  selector: 'app-secret-lair-section',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    IonIcon,
    EmptyStateComponent
  ],
  templateUrl: './secret-lair-section.component.html',
  styleUrls: ['./secret-lair-section.component.scss']
})
export class SecretLairSectionComponent implements OnDestroy {
  public langService = inject(LanguageService);
  public t = this.langService.t;

  // Inputs & Outputs
  products = input<MtgProduct[]>([]);
  gridColumns = input<number>(3);
  viewMode = input<ViewModeType>('grid');
  removeProduct = output<string>();
  refresh = output<void>();

  // Filter Signals
  searchQuery = signal<string>('');
  activeChip = signal<SecretLairChip>('all');
  foilFilter = signal<SecretLairFoilFilter>('all');
  sortMode = signal<string>('recent');
  hideNAPrices = signal<boolean>(localStorage.getItem('sl_hide_na') === 'true');
  displayLimit = signal<number>(48);

  private chartInstances: { [key: string]: Chart } = {};

  constructor() {
    addIcons({
      sparklesOutline,
      flameOutline,
      cardOutline,
      cubeOutline,
      pricetagOutline,
      openOutline,
      trashOutline,
      trendingUpOutline,
      trendingDownOutline,
      shieldCheckmarkOutline,
      warningOutline,
      searchOutline,
      refresh,
      eyeOutline,
      eyeOffOutline
    });

    effect(() => {
      const list = this.displayedProducts();
      setTimeout(() => {
        this.renderCharts(list);
      }, 50);
    });
  }

  ngOnDestroy() {
    Object.values(this.chartInstances).forEach(c => c.destroy());
    this.chartInstances = {};
  }

  // Filtered Secret Lair Products
  filteredProducts = computed(() => {
    const raw = this.products();
    const q = this.searchQuery().toLowerCase().trim();
    const chip = this.activeChip();
    const foil = this.foilFilter();

    // 1. Filtra solo drop Secret Lair
    let list = raw.filter(p => {
      if (p.isSecretLair) return true;
      const name = (p.nome || '').toLowerCase();
      const exp = (p.expansion || '').toLowerCase();
      return name.includes('secret lair') || exp.includes('secret lair');
    });

    // 2. Filtro Ricerca
    if (q) {
      list = list.filter(p => (p.nome || '').toLowerCase().includes(q));
    }

    // 3. Filtro Quick Chips
    if (chip === 'commander') {
      list = list.filter(p => {
        const name = (p.nome || '').toLowerCase();
        return p.dropType === 'commander' || p.dropType === 'countdown' || name.includes('commander') || name.includes('deck') || name.includes('heads i win') || name.includes('angels') || name.includes('cats') || name.includes('countdown kit') || name.includes('encyclopedia') || name.includes('goblin storm') || name.includes('miku') || name.includes('dandân');
      });
    } else if (chip === 'bundles') {
      list = list.filter(p => {
        const name = (p.nome || '').toLowerCase();
        return p.dropType === 'bundle' || name.includes('bundle') || name.includes('superdrop') || name.includes('festival in a box') || name.includes('all-in') || name.includes('collection');
      });
    } else if (chip === 'artist') {
      list = list.filter(p => {
        const name = (p.nome || '').toLowerCase();
        return p.dropType === 'artist-series' || name.includes('artist series') || name.includes('seb mckinnon') || name.includes('junji ito') || name.includes('johannes voss') || name.includes('mark poole') || name.includes('rebecca guay') || name.includes('john avon') || name.includes('nils hamm') || name.includes('rovina cai') || name.includes('dan frazier') || name.includes('fiona staples') || name.includes('jen bartel') || name.includes('kevin eastman');
      });
    } else if (chip === 'universes') {
      list = list.filter(p => {
        const name = (p.nome || '').toLowerCase();
        return p.dropType === 'universes-beyond' || name.includes('marvel') || name.includes('deadpool') || name.includes('tomb raider') || name.includes('street fighter') || name.includes('warhammer') || name.includes('transformers') || name.includes('godzilla') || name.includes('monty python') || name.includes('ghostbusters') || name.includes('fallout') || name.includes('hatsune miku') || name.includes('d&d') || name.includes('dungeons') || name.includes('ninja turtles') || name.includes('garfield') || name.includes('the hobbit') || name.includes('stardew');
      });
    } else if (chip === 'lands') {
      list = list.filter(p => {
        const name = (p.nome || '').toLowerCase();
        return p.dropType === 'lands' || name.includes('land') || name.includes('lands') || name.includes('pixel snow') || name.includes('space') || name.includes('tokyo') || name.includes('astrology');
      });
    } else if (chip === 'bargains') {
      list = list.filter(p => {
        const price = p.prezzoAttuale || 0;
        if (price <= 0) return false;
        // Exclude empty drops with 0 stock
        if (p.stock !== undefined && p.stock !== null && p.stock <= 0) return false;
        // Exclude fake MSRP placeholders
        if (p.ai_reason && p.ai_reason.toLowerCase().includes('listino di riferimento') && (!p.stock || p.stock <= 0)) return false;

        const isDeck = (p.nome || '').toLowerCase().includes('deck') || (p.nome || '').toLowerCase().includes('commander');
        const threshold = isDeck ? 160 : 45;
        const hasRealDiscount = price <= threshold;
        const hasRealAiCompra = !!(p.ai_verdict && p.ai_verdict.toUpperCase().includes('COMPRA') && (!p.ai_reason || !p.ai_reason.includes('Listino di riferimento')));
        return hasRealDiscount || hasRealAiCompra;
      });
    }

    // 4. Filtro Foil
    if (foil === 'foil') {
      list = list.filter(p => p.foil === true || (p.nome || '').toLowerCase().includes('foil'));
    } else if (foil === 'nonfoil') {
      list = list.filter(p => p.foil === false && !(p.nome || '').toLowerCase().includes('foil'));
    }

    // 5. Filtro Hide N/A (Nascondi N/A)
    if (this.hideNAPrices()) {
      list = list.filter(p =>
        p.prezzoAttuale !== null &&
        p.prezzoAttuale !== undefined &&
        p.prezzoAttuale > 0 &&
        (p.stock === undefined || p.stock === null || p.stock > 0)
      );
    }

    // 6. Ordinamento
    switch (this.sortMode()) {
      case 'name':
        return list.sort((a, b) => (a.nome || '').localeCompare(b.nome || ''));
      case 'price-asc':
        return list.sort((a, b) => (a.prezzoAttuale || 999999) - (b.prezzoAttuale || 999999));
      case 'price-desc':
        return list.sort((a, b) => (b.prezzoAttuale || 0) - (a.prezzoAttuale || 0));
      case 'recent':
      default:
        return list.sort((a, b) => {
          const tA = a.releaseDate ? new Date(a.releaseDate).getTime() : (a.dataInserimento ? new Date(a.dataInserimento).getTime() : 0);
          const tB = b.releaseDate ? new Date(b.releaseDate).getTime() : (b.dataInserimento ? new Date(b.dataInserimento).getTime() : 0);
          return tB - tA;
        });
    }
  });

  // Displayed Slice for Smooth UI Performance
  displayedProducts = computed(() => {
    return this.filteredProducts().slice(0, this.displayLimit());
  });

  loadMore() {
    this.displayLimit.update(limit => limit + 48);
  }

  // Chart.js Rendering
  private renderCharts(list: MtgProduct[]) {
    list.slice(0, 30).forEach(item => {
      const canvas = document.getElementById('sl-chart-' + item.id) as HTMLCanvasElement;
      if (!canvas || !item.storico || item.storico.length === 0) return;

      if (this.chartInstances[item.id]) {
        this.chartInstances[item.id].destroy();
        delete this.chartInstances[item.id];
      }

      const labels = item.storico.map(h => h.data);
      const data = item.storico.map(h => h.prezzo);

      const ctx = canvas.getContext('2d');
      const gradient = ctx ? createThemeGradient(ctx, '--chart-primary', 0.25, 0.0, 55) : undefined;

      const datasets: ChartDataset<'line'>[] = [{
        label: 'Prezzo (€)',
        data: data,
        borderColor: CHART_THEME.colors.primary,
        borderWidth: 2,
        pointRadius: 0,
        pointHoverRadius: 4,
        fill: true,
        backgroundColor: gradient || 'rgba(99, 102, 241, 0.08)',
        tension: 0.25
      }];

      this.chartInstances[item.id] = new Chart(canvas, {
        type: 'line',
        data: { labels, datasets },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          animation: false,
          plugins: {
            legend: { display: false },
            tooltip: {
              enabled: true,
              backgroundColor: 'rgba(15, 23, 42, 0.9)',
              titleColor: '#f8fafc',
              bodyColor: '#94a3b8',
              borderColor: 'rgba(255, 255, 255, 0.1)',
              borderWidth: 1,
              padding: 6,
              displayColors: false,
              callbacks: {
                label: (context) => `€${context.parsed.y?.toFixed(2)}`
              }
            }
          },
          scales: {
            x: { display: false },
            y: { display: false }
          }
        }
      });
    });
  }

  // Helper Methods
  cleanDropName(name: string): string {
    if (!name) return '';
    return name
      .replace(/^Magic:\s*The Gathering\s*-\s*/i, '')
      .replace(/^Secret Lair Drop Series:\s*/i, '')
      .replace(/^Secret Lair:\s*/i, '')
      .trim();
  }

  isFoilDrop(item: MtgProduct): boolean {
    if (item.foil === true) return true;
    return (item.nome || '').toLowerCase().includes('foil');
  }

  getSecretLairVerdict(item: MtgProduct): { badge: string; type: 'deal' | 'scalper' | 'fair'; text: string } {
    const price = item.prezzoAttuale;
    if (!price || price <= 0) {
      return { badge: 'N/A', type: 'fair', text: 'Prezzo non disponibile' };
    }

    const name = (item.nome || '').toLowerCase();
    const isDeck = name.includes('deck') || name.includes('commander') || name.includes('countdown');
    const isBundle = name.includes('bundle') || name.includes('festival');

    if (isDeck) {
      if (price <= 150) return { badge: '🎯 PREZZO EQUO', type: 'deal', text: 'Prezzo in linea con il lancio WotC (~$149).' };
      if (price > 320) return { badge: '⚠️ ALLERTA BAGARINI', type: 'scalper', text: 'Prezzo fortemente speculato rispetto al lancio.' };
      return { badge: '📊 VALORE REGOLARE', type: 'fair', text: 'Prezzo di mercato secondario consolidato.' };
    }

    if (isBundle) {
      return { badge: '📦 BUNDLE COLLECTION', type: 'fair', text: 'Set cumulativo multi-drop.' };
    }

    if (price <= 42) return { badge: '🟢 OCCASIONE', type: 'deal', text: 'Prezzo molto vicino all\'MSRP ufficiale WotC.' };
    if (price >= 120) return { badge: '⚠️ FORTE SOVRAPPREZZO', type: 'scalper', text: 'Drop raro con elevato premio speculativo.' };
    return { badge: '✨ PREZZO MERCATO', type: 'fair', text: 'Quotazione standard mercato europeo.' };
  }

  selectChip(chip: SecretLairChip) {
    this.activeChip.set(chip);
    this.displayLimit.set(48);
  }

  setFoilFilter(foil: SecretLairFoilFilter) {
    this.foilFilter.set(foil);
    this.displayLimit.set(48);
  }

  onSearchInput(event: Event) {
    const target = event.target as HTMLInputElement;
    if (target) {
      this.searchQuery.set(target.value);
      this.displayLimit.set(48);
    }
  }

  onSortChange(event: Event) {
    const target = event.target as HTMLSelectElement;
    if (target) {
      this.sortMode.set(target.value);
      this.displayLimit.set(48);
    }
  }

  onDelete(id: string) {
    this.removeProduct.emit(id);
  }

  onCardClick(item: MtgProduct) {
    const url = this.getCardmarketUrl(item) || this.getOfficialSecretLairUrl(item);
    window.open(url, '_blank');
  }

  toggleHideNA() {
    this.hideNAPrices.update(v => {
      const next = !v;
      localStorage.setItem('sl_hide_na', String(next));
      return next;
    });
    this.displayLimit.set(48);
  }

  onRefreshClick() {
    this.refresh.emit();
  }

  cleanDropNameForSearch(name?: string): string {
    if (!name) return '';
    let clean = name
      .replace(/^Secret Lair (Drop( Series)?:?|Bundle:?|Decks?:?|Commander Deck:?|Festival in a Box:?|Promo:?)\s*/i, '')
      .replace(/^Secret Lair x\s*/i, '')
      .replace(/^Secret Lair:\s*/i, '')
      .replace(/\b(Set|Foil Edition|Non-Foil Edition|Traditional Foil|Rainbow Foil|Galaxy Foil|Raised Foil|Foil|Non-Foil|Playset)\b/gi, '')
      .replace(/["':|()]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

    // Remove franchise duplicate prefix if repeated (e.g. "Stardew Valley Welcome to Stardew Valley" -> "Welcome to Stardew Valley")
    const franchiseMatch = clean.match(/^(Stardew Valley|Marvel s|Marvel|Tomb Raider|Monty Python|Street Fighter|Warhammer 40000|Transformers|Ghostbusters|Fallout|Hatsune Miku|Jurassic World|Dungeons & Dragons|D&D|Garfield|Sonic the Hedgehog)\s+(.+)$/i);
    if (franchiseMatch && franchiseMatch[2].toLowerCase().includes(franchiseMatch[1].toLowerCase().replace(/ s$/, ''))) {
      clean = franchiseMatch[2].trim();
    }

    return clean;
  }

  getOfficialSecretLairUrl(item: MtgProduct): string {
    const slug = (item.nome || '')
      .toLowerCase()
      .replace(/['’]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '');
    return `https://secretlair.wizards.com/eu/it/product/${slug}`;
  }

  getScryfallUrl(item: MtgProduct): string {
    const clean = this.cleanDropNameForSearch(item.nome);
    return `https://scryfall.com/search?q=set%3Asld+${encodeURIComponent(clean)}`;
  }

  getCardmarketUrl(item: MtgProduct): string {
    const clean = this.cleanDropNameForSearch(item.nome);
    return `https://www.cardmarket.com/it/Magic/Products/Search?searchString=${encodeURIComponent(clean)}`;
  }

  getCardTraderUrl(item: MtgProduct): string {
    const rawUrl = item.url?.trim() || (item.id ? `https://www.cardtrader.com/it/cards/${item.id}` : 'https://www.cardtrader.com');
    if (rawUrl === 'https://www.cardtrader.com') return rawUrl;
    const base = rawUrl.startsWith('http') ? rawUrl : `https://www.cardtrader.com/it/cards/${item.id}`;
    const separator = base.includes('?') ? '&' : '?';
    return `${base}${separator}q[term][user.can_sell_sealed_with_ct_zero]=true&q[term][user.can_sell_via_hub]=true`;
  }

  getCategoryBadge(item: MtgProduct): { label: string; icon: string; styleClass: string } {
    const type = item.dropType || '';
    const name = (item.nome || '').toLowerCase();

    if (type === 'commander' || name.includes('commander') || name.includes('deck') || name.includes('heads i win') || name.includes('angels') || name.includes('cats') || name.includes('miku') || name.includes('goblin storm')) {
      return { label: 'DECK COMMANDER', icon: '👑', styleClass: 'cat-commander' };
    }
    if (type === 'countdown' || name.includes('countdown') || name.includes('encyclopedia')) {
      return { label: 'COUNTDOWN KIT', icon: '⏳', styleClass: 'cat-countdown' };
    }
    if (type === 'bundle' || name.includes('bundle') || name.includes('superdrop') || name.includes('festival in a box') || name.includes('all-in')) {
      return { label: 'SUPERDROP BUNDLE', icon: '📦', styleClass: 'cat-bundle' };
    }
    if (type === 'artist-series' || name.includes('artist series') || name.includes('seb mckinnon') || name.includes('junji ito') || name.includes('mark poole') || name.includes('rebecca guay') || name.includes('dan frazier')) {
      return { label: 'ARTIST SERIES', icon: '🎨', styleClass: 'cat-artist' };
    }
    if (type === 'universes-beyond' || name.includes('marvel') || name.includes('deadpool') || name.includes('tomb raider') || name.includes('street fighter') || name.includes('warhammer') || name.includes('transformers') || name.includes('godzilla') || name.includes('monty python') || name.includes('ghostbusters') || name.includes('fallout') || name.includes('d&d') || name.includes('ninja turtles') || name.includes('the hobbit')) {
      return { label: 'UNIVERSES BEYOND', icon: '🪐', styleClass: 'cat-universes' };
    }
    if (type === 'lands' || name.includes('land') || name.includes('pixel snow') || name.includes('space') || name.includes('tokyo') || name.includes('astrology')) {
      return { label: 'SPECIAL LANDS', icon: '🏔️', styleClass: 'cat-lands' };
    }
    return { label: 'SECRET LAIR DROP', icon: '🔮', styleClass: 'cat-drop' };
  }

  formatReleaseDate(dateStr?: string): string {
    if (!dateStr || dateStr === '2024-01-01') return '';
    try {
      const d = new Date(dateStr);
      if (isNaN(d.getTime())) return '';
      const months = ['Gen', 'Feb', 'Mar', 'Apr', 'Mag', 'Giu', 'Lug', 'Ago', 'Set', 'Ott', 'Nov', 'Dic'];
      return `${d.getDate()} ${months[d.getMonth()]} ${d.getFullYear()}`;
    } catch {
      return '';
    }
  }
}
