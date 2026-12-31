<script setup lang="ts">
import {useId} from 'vue';
import type {NavigationGroup} from '@/navigationCatalog';
import {requiredClientUpdate,updateRouteAllowed} from '@/clientUpdates';
import ThemeNavIcon from '@/ui-foundation/ThemeNavIcon.vue';
import {usesStarboundFields} from '@/ui-foundation/starboundFields';
import AiUnreadBadge from './AiUnreadBadge.vue';
defineProps<{groups:NavigationGroup[]}>();
defineEmits<{navigate:[]}>();
const menuId=useId();
const descriptionId=(path:string)=>`${menuId}-${path.replace(/[^a-z0-9]/gi,'_')}`;
</script>
<template>
  <section v-for="group in groups" :key="group.title" class="navigation-group" :class="{'navigation-group--star-more':usesStarboundFields()}">
    <h3>{{group.title}}</h3>
    <nav class="feature-menu" :aria-label="group.title">
      <template v-for="item in group.items" :key="item.path">
        <router-link v-if="!requiredClientUpdate()||updateRouteAllowed(item.path)" :to="item.path" :aria-describedby="descriptionId(item.path)" @click="$emit('navigate')"><ThemeNavIcon :path="item.path"/><strong>{{item.label}}<AiUnreadBadge v-if="item.path==='/ai'"/></strong><span :id="descriptionId(item.path)" aria-hidden="true">{{item.description}}</span></router-link>
        <div v-else class="feature-menu-disabled" aria-disabled="true"><strong>{{item.label}}</strong><span>更新客户端后可用</span></div>
      </template>
    </nav>
  </section>
</template>
<style>
.navigation-group{margin:0 0 24px}.navigation-group h3{color:var(--muted);font-size:.85rem;margin:0 0 10px}.feature-menu{display:grid!important;grid-template-columns:repeat(2,minmax(0,1fr));border-top:1px solid var(--line);border-left:1px solid var(--line)}.feature-menu a,.feature-menu-disabled{display:grid;gap:6px;align-content:center;min-width:0;min-height:78px;padding:14px;border-right:1px solid var(--line);border-bottom:1px solid var(--line);color:var(--ink);text-decoration:none;overflow-wrap:anywhere}.feature-menu a.router-link-active{background:var(--blue-soft);color:var(--blue)}.feature-menu span{font-size:.75rem;font-weight:400;color:var(--muted);line-height:1.5}.feature-menu-disabled{opacity:.5}
</style>
<style scoped>
.navigation-group--star-more{
 --more-star-paper:var(--paper);--more-star-band:#f5edf8;--more-star-border:#d6c6e4;--more-star-ink:#513280;--more-star-accent:#533487;
 margin-bottom:12px;padding:10px;border:1px solid var(--more-star-border);border-radius:10px;background:var(--more-star-band);
}
.navigation-group--star-more h3{margin:0 0 8px;padding-inline-start:8px;border-inline-start:2px solid #bc465b;color:var(--more-star-ink)}
.navigation-group--star-more .feature-menu{gap:7px;border:0}
.navigation-group--star-more .feature-menu>a,.navigation-group--star-more .feature-menu-disabled{
 border:1px solid var(--more-star-border);border-radius:8px;background:var(--more-star-paper);
}
.navigation-group--star-more .feature-menu>a{color:var(--more-star-ink)}
.navigation-group--star-more .feature-menu>a:not(.router-link-active):hover{background:#faf3fb;border-color:var(--more-star-accent)}
.navigation-group--star-more .feature-menu>a.router-link-active{
 color:var(--more-star-ink);background:#eee3f7;border-color:var(--more-star-accent);
 box-shadow:inset 2px 0 var(--more-star-accent);
}
.navigation-group--star-more .feature-menu>a.router-link-active:hover{background:#e6d6f1}
.navigation-group--star-more .feature-menu>a:focus-visible{outline:2px solid #2557bd;outline-offset:2px}
@media(max-width:420px){
 .navigation-group--star-more{padding:8px}
 .navigation-group--star-more .feature-menu>a,.navigation-group--star-more .feature-menu-disabled{min-height:70px;padding:9px}
}
</style>
