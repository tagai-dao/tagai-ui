<script setup lang="ts">
import {computed} from 'vue'
import {useRoute} from 'vue-router'
import RelationshipPanel from './RelationshipPanel.vue'
const route=useRoute(), id=computed(()=>String(route.params.accountId))
</script>
<template><main class="p-3 overflow-y-auto"><RelationshipPanel :account-id="id" show-games/></main></template>
